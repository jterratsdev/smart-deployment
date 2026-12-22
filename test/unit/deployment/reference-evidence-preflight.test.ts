import { expect } from 'chai';
import { describe, it } from 'mocha';
import { DependencyGraphBuilder } from '../../../src/dependencies/dependency-graph-builder.js';
import {
  refreshReferenceEvidence,
  assertReferenceTargetMatches,
} from '../../../src/deployment/reference-evidence-preflight.js';
import { resolveAnalysisReferences } from '../../../src/analysis/reference-resolution-service.js';
import type { ReferenceResolutionProvider } from '../../../src/types/reference-resolution.js';
import { createReferenceEvidenceWaveCheck } from '../../../src/deployment/reference-evidence-wave-check.js';
import { WaveBuilder } from '../../../src/waves/wave-builder.js';
import {
  assertRemediationEvidenceScope,
  prepareExecutionRemediation,
} from '../../../src/deployment/deployment-plan-guard.js';

const target = { orgId: 'org-one', principal: 'user-one', apiVersion: '68.0' };
function fixture() {
  const builder = new DependencyGraphBuilder();
  builder.addComponent({
    type: 'ApexClass',
    name: 'Consumer',
    filePath: '/tmp/Consumer.cls',
    dependencies: new Set(['CustomField:Account.Name']),
    dependents: new Set(),
    priorityBoost: 0,
  });
  return builder.build();
}
function provider(present: boolean, orgId = target.orgId): ReferenceResolutionProvider {
  return {
    resolve: async () => ({
      target: { ...target, orgId },
      observations: [
        {
          reference: 'CustomField:Account.Name',
          status: present ? 'target-present' : 'target-unknown',
          reason: 'test observation',
          evidence: {
            resolver: 'describe',
            source: 'describe:Account',
            observedAt: new Date().toISOString(),
            apiVersion: target.apiVersion,
            orgId,
            principal: target.principal,
            completeness: 'positive-only',
          },
        },
      ],
    }),
  };
}
describe('reference evidence execution preflight', () => {
  it('keeps an excluded local prerequisite blocking despite unsolicited positive target evidence', async () => {
    const analysis = fixture();
    analysis.graph.get('ApexClass:Consumer')!.add('CustomObject:Account');
    analysis.scopeExcludedLocalReferences = ['CustomField:Account.Name'];
    let queried: readonly string[] = [];
    const result = await resolveAnalysisReferences(analysis, {
      targetOrg: 'alias',
      apiVersion: '68.0',
      provider: {
        resolve: async (references) => {
          queried = references;
          return provider(true).resolve(references, 'alias', '68.0');
        },
      },
    });
    expect(queried).to.deep.equal(['CustomObject:Account']);
    expect(result.executionGraph!.get('ApexClass:Consumer')!.has('CustomField:Account.Name')).to.equal(true);
    expect(result.referenceResolutions!.observations).to.deep.include({
      reference: 'CustomField:Account.Name',
      status: 'target-unknown',
      reason: 'Local prerequisite excluded by deployment scope; include its source definition in the scope.',
    });
    const refreshed = await refreshReferenceEvidence(result, 'alias', '68.0', provider(true));
    expect(refreshed.executionGraph!.get('ApexClass:Consumer')!.has('CustomField:Account.Name')).to.equal(true);
  });
  it('does not allow legacy source-edit phases to outlive target evidence without per-wave checks', () => {
    expect(() =>
      assertRemediationEvidenceScope(
        {
          cycles: [
            {
              id: 'cycle',
              nodes: ['ApexClass:A', 'ApexClass:B'],
              strategy: 'comment-reference',
              warnings: [],
              edits: [],
              deployPhases: [],
            },
          ],
          supported: true,
          warnings: [],
        },
        {
          target,
          observations: [{ reference: 'CustomField:Account.Name', status: 'target-present', reason: 'observed' }],
        }
      )
    ).to.throw('Legacy source-edit cycle remediation');
  });
  it('checks evidence again after a long wave or barrier wait and blocks a lost prerequisite', async () => {
    const result = await resolveAnalysisReferences(fixture(), {
      targetOrg: 'alias',
      apiVersion: '68.0',
      provider: provider(true),
    });
    const waves = new WaveBuilder().generateWaves(result.executionGraph!).waves;
    let calls = 0;
    const check = createReferenceEvidenceWaveCheck({
      analysis: result,
      waves,
      targetOrg: 'alias',
      apiVersion: '68.0',
      now: () => Date.now() + 6 * 60 * 1000,
      provider: {
        resolve: async (...args) => {
          calls++;
          return provider(false).resolve(...args);
        },
      },
    });
    let message = '';
    try {
      await check();
    } catch (error) {
      message = (error as Error).message;
    }
    expect(calls).to.equal(1);
    expect(message).to.include('Dependency evidence changed');
    expect(message).to.include('CustomField:Account.Name');
  });
  it('does not re-query fresh evidence between short waves', async () => {
    const result = await resolveAnalysisReferences(fixture(), {
      targetOrg: 'alias',
      apiVersion: '68.0',
      provider: provider(true),
    });
    await createReferenceEvidenceWaveCheck({
      analysis: result,
      waves: [],
      targetOrg: 'alias',
      apiVersion: '68.0',
      provider: {
        resolve: async () => {
          throw new Error('Unexpected query');
        },
      },
    })();
  });
  it('cannot bypass unresolved prerequisites through legacy cycle remediation', () => {
    expect(() =>
      prepareExecutionRemediation({
        graph: new Map([
          ['ApexClass:A', new Set(['ApexClass:B', 'ApexClass:Missing'])],
          ['ApexClass:B', new Set(['ApexClass:A'])],
        ]),
        components: new Map(),
        waves: [],
        destructive: false,
        allowCycleRemediation: true,
        log: () => undefined,
      })
    ).to.throw('Unresolved dependency ApexClass:Missing');
  });
  it('re-queries the target and restores blockers when prior observations cannot be confirmed', async () => {
    let result = await resolveAnalysisReferences(fixture(), {
      targetOrg: 'alias',
      apiVersion: '68.0',
      provider: provider(true),
    });
    expect(result.executionGraph!.get('ApexClass:Consumer')!.size).to.equal(0);
    result = await refreshReferenceEvidence(result, 'alias', '68.0', provider(false));
    expect([...result.executionGraph!.get('ApexClass:Consumer')!]).to.deep.equal(['CustomField:Account.Name']);
    expect([...result.graph.get('ApexClass:Consumer')!]).to.deep.equal(['CustomField:Account.Name']);
  });
  it('rejects an alias that now identifies a different org', async () => {
    const result = await resolveAnalysisReferences(fixture(), {
      targetOrg: 'alias',
      apiVersion: '68.0',
      provider: provider(true),
    });
    let message = '';
    try {
      await refreshReferenceEvidence(result, 'alias', '68.0', provider(true, 'org-two'));
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).to.include('target context changed');
  });
  it('compares persisted target principal and API version on resume', () => {
    expect(() => assertReferenceTargetMatches(target, { ...target, principal: 'another-user' })).to.throw(
      'target context changed'
    );
    expect(() => assertReferenceTargetMatches(target, { ...target, apiVersion: '67.0' })).to.throw(
      'target context changed'
    );
    expect(() => assertReferenceTargetMatches(target, undefined)).to.throw('target context changed');
  });
  it('does not treat an identity-only report as permanently fresh between waves', async () => {
    const analysis = fixture();
    analysis.graph.get('ApexClass:Consumer')!.clear();
    analysis.referenceResolutions = { target, observations: [] };
    const check = createReferenceEvidenceWaveCheck({
      analysis,
      waves: new WaveBuilder().generateWaves(analysis.graph).waves,
      targetOrg: 'alias',
      apiVersion: target.apiVersion,
      provider: { resolve: async () => ({ target: { ...target, orgId: 'another' }, observations: [] }) },
    });
    const error = await check().catch((e: Error) => e);
    expect(error).to.be.instanceOf(Error).with.property('message').that.includes('target context changed');
  });
  it('does not request a target during offline preflight', async () => {
    await refreshReferenceEvidence(fixture(), undefined, '68.0', {
      resolve: async () => {
        throw new Error('Unexpected network access');
      },
    });
  });
});
