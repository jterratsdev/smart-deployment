import { mock } from 'node:test';
import { expect } from 'chai';
import { describe, it } from 'mocha';
import { SfTargetReferenceProvider } from '../../../src/deployment/sf-target-reference-provider.js';
import { buildExecutionProjection } from '../../../src/dependencies/reference-resolution.js';
import { DependencyGraphBuilder } from '../../../src/dependencies/dependency-graph-builder.js';
import { resolveAnalysisReferences } from '../../../src/analysis/reference-resolution-service.js';

type Observation = { owner: string; field: string; hasDefinition: boolean; hasGrant: boolean };
const now = '2026-12-09T00:00:00.000Z';
const reference = 'PermissionField:Idea.Attachment';
const available: Observation = { owner: 'Idea', field: 'Attachment', hasDefinition: true, hasGrant: true };
const provider = (lookup?: (owner: string, field: string) => Promise<Observation | undefined>) =>
  new SfTargetReferenceProvider({
    now: () => now,
    connect: async () => ({
      identity: async () => ({ orgId: 'org', principal: 'user' }),
      describe: async (name) => ({ name, fields: [] }),
      tabs: async () => [],
      matchingRules: async () => ({ records: [], done: true }),
      permissionField: lookup,
    }),
  });

describe('Permission-only field references', () => {
  it('does not substitute target grants for a local field excluded by deployment scope', async () => {
    mock.timers.enable({ now: Date.parse(now), apis: ['Date'] });
    try {
      const builder = new DependencyGraphBuilder();
      builder.addComponent({
        type: 'Profile',
        name: 'Admin',
        filePath: '',
        dependencies: new Set([reference]),
        dependents: new Set(),
        priorityBoost: 0,
      });
      const analysis = builder.build();
      analysis.scopeExcludedLocalReferences = ['CustomField:Idea.Attachment'];
      const result = await resolveAnalysisReferences(analysis, {
        targetOrg: 'org',
        apiVersion: '67.0',
        provider: provider(async () => available),
      });
      expect([...result.executionGraph!.get('Profile:Admin')!]).to.deep.equal([reference]);
      expect(result.referenceResolutions!.observations.find((o) => o.reference === reference)?.status).to.equal(
        'target-unknown'
      );
    } finally {
      mock.timers.reset();
    }
  });
  it('uses exact target permission evidence without asserting SOQL field availability', async () => {
    const report = await provider(async (owner, field) => {
      expect([owner, field]).to.deep.equal(['Idea', 'Attachment']);
      return available;
    }).resolve([reference, 'CustomField:Idea.Attachment'], 'org', '67.0');
    expect(report.observations.find((o) => o.reference === reference)?.status).to.equal('target-present');
    const graph = new Map([
      ['Profile:Admin', new Set([reference])],
      ['ApexClass:Consumer', new Set(['CustomField:Idea.Attachment'])],
    ]);
    const result = buildExecutionProjection(graph, report, { target: report.target, now });
    expect([...result.graph.get('Profile:Admin')!]).to.deep.equal([]);
    expect([...result.graph.get('ApexClass:Consumer')!]).to.deep.equal(['CustomField:Idea.Attachment']);
    graph.set('CustomField:Idea.Attachment', new Set());
    expect([
      ...buildExecutionProjection(graph, report, { target: report.target, now }).graph.get('Profile:Admin')!,
    ]).to.deep.equal(['CustomField:Idea.Attachment']);
  });

  for (const observation of [
    undefined,
    { ...available, owner: 'Other' },
    { ...available, field: 'Other' },
    { ...available, hasDefinition: false },
    { ...available, hasGrant: false },
  ]) {
    it(`keeps incomplete evidence unresolved: ${JSON.stringify(observation)}`, async () => {
      const report = await provider(async () => observation).resolve([reference], 'org', '67.0');
      expect(report.observations[0].status).to.equal('target-unknown');
    });
  }
  it('rejects malformed identities and failed lookups', async () => {
    let calls = 0;
    const resolver = provider(async () => {
      calls++;
      throw Error('unavailable');
    });
    const report = await resolver.resolve(['PermissionField:Idea.Attachment/../x', reference], 'org', '67.0');
    expect(calls).to.equal(1);
    expect(report.observations.every((o) => o.status === 'target-unknown')).to.equal(true);
  });
});
