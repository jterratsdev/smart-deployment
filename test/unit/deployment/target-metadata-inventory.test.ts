import { expect } from 'chai';
import { describe, it } from 'mocha';
import {
  SfTargetReferenceProvider,
  type TargetReferenceConnection,
} from '../../../src/deployment/sf-target-reference-provider.js';
import { buildExecutionProjection } from '../../../src/dependencies/reference-resolution.js';

function provider(listMetadata: TargetReferenceConnection['listMetadata']): SfTargetReferenceProvider {
  return new SfTargetReferenceProvider({
    now: () => '2026-11-24T00:00:00.000Z',
    connect: async () => ({
      identity: async () => ({ orgId: 'org-fixture', principal: 'user-fixture' }),
      describe: async (name) => ({ name, fields: [] }),
      tabs: async () => [],
      matchingRules: async () => ({ records: [], done: true }),
      listMetadata,
    }),
  });
}

describe('Target Agentforce metadata references', () => {
  it('verifies all four metadata kinds with one inventory lookup per type per call', async () => {
    const requests: string[] = [];
    const resolver = provider(async (type) => {
      requests.push(type);
      return [{ fullName: 'Known', type }];
    });
    const references = [
      'ApexClass:Known',
      'Flow:Known',
      'GenAiPromptTemplate:Known',
      'AiAuthoringBundle:Known',
      'Flow:Other',
      'Flow:Known',
    ];
    const result = await resolver.resolve(references, 'fixture', '68.0');
    expect(requests.sort()).to.deep.equal(['AiAuthoringBundle', 'ApexClass', 'Flow', 'GenAiPromptTemplate']);
    expect(result.observations.filter((entry) => entry.status === 'target-present')).to.have.length(4);
    expect(result.observations.find((entry) => entry.reference === 'Flow:Other')?.status).to.equal('target-unknown');
    await resolver.resolve(['Flow:Known'], 'another-org', '68.0');
    expect(requests).to.have.length(5);
  });

  it('retains unknown outcomes on absent, unavailable or mismatched inventories without leaking errors', async () => {
    const absent = await provider(async () => []).resolve(['Flow:Absent'], 'fixture', '68.0');
    const failed = await provider(async () => {
      throw new Error('secret-token');
    }).resolve(['ApexClass:Known'], 'fixture', '68.0');
    const wrongType = await provider(async () => [{ fullName: 'Known', type: 'Other' }]).resolve(
      ['Flow:Known'],
      'fixture',
      '68.0'
    );
    for (const report of [absent, failed, wrongType]) {
      expect(report.observations[0].status).to.equal('target-unknown');
      expect(JSON.stringify(report)).not.to.include('secret-token');
    }
  });

  it('keeps exact namespaced identities and refuses ambiguous or unsafe identities', async () => {
    let requests = 0;
    const resolver = provider(async () => {
      requests++;
      return [{ fullName: 'ns.Service' }, { fullName: 'Duplicate' }, { fullName: 'Duplicate' }];
    });
    const result = await resolver.resolve(
      ['ApexClass:ns.Service', 'ApexClass:Service', 'ApexClass:Duplicate', 'Flow:../bad'],
      'fixture',
      '68.0'
    );
    expect(requests).to.equal(1);
    expect(result.observations.find((entry) => entry.reference === 'ApexClass:ns.Service')?.status).to.equal(
      'target-present'
    );
    expect(result.observations.find((entry) => entry.reference === 'ApexClass:Service')?.status).to.equal(
      'target-unknown'
    );
    expect(result.observations.find((entry) => entry.reference === 'ApexClass:Duplicate')?.status).to.equal(
      'ambiguous'
    );
  });

  it('removes verified external prerequisites from scheduling while preserving local definitions', async () => {
    const report = await provider(async (type) => [{ fullName: 'Known', type }]).resolve(
      ['Flow:Known'],
      'fixture',
      '68.0'
    );
    const graph = new Map([['AiAuthoringBundle:Agent', new Set(['Flow:Known'])]]);
    const context = { target: report.target, now: '2026-11-24T00:00:01.000Z' };
    expect(buildExecutionProjection(graph, report, context).graph.get('AiAuthoringBundle:Agent')?.size).to.equal(0);
    graph.set('Flow:Known', new Set());
    expect(
      buildExecutionProjection(graph, report, context).graph.get('AiAuthoringBundle:Agent')?.has('Flow:Known')
    ).to.equal(true);
  });

  it('verifies named credentials by exact metadata identity without claiming authenticated access', async () => {
    const report = await provider(async (type) => [{ fullName: 'Bank', type }]).resolve(
      ['NamedCredential:Bank', 'NamedCredential:Missing'],
      'fixture',
      '67.0'
    );
    expect(report.observations.map((entry) => entry.status)).to.deep.equal(['target-present', 'target-unknown']);
    const graph = new Map([
      ['ExternalServiceRegistration:Bank', new Set(['NamedCredential:Bank'])],
      ['NamedCredential:Bank', new Set<string>()],
    ]);
    expect(
      buildExecutionProjection(graph, report, {
        target: report.target,
        now: '2026-11-24T00:00:01.000Z',
      })
        .graph.get('ExternalServiceRegistration:Bank')
        ?.has('NamedCredential:Bank')
    ).to.equal(true);
  });
});
