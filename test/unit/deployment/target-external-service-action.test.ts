import { expect } from 'chai';
import { describe, it } from 'mocha';
import { SfTargetReferenceProvider } from '../../../src/deployment/sf-target-reference-provider.js';
import { buildExecutionProjection } from '../../../src/dependencies/reference-resolution.js';

type Action = { name?: string; type?: string; invalidAction?: boolean; actionErrorDetail?: string | null };

function provider(action?: (name: string) => Promise<Action | undefined>): SfTargetReferenceProvider {
  return new SfTargetReferenceProvider({
    now: () => '2026-12-07T00:00:00.000Z',
    connect: async () => ({
      identity: async () => ({ orgId: 'org', principal: 'user' }),
      describe: async (name) => ({ name, fields: [] }),
      tabs: async () => [],
      matchingRules: async () => ({ records: [], done: true }),
      listMetadata: async () => [{ type: 'ExternalServiceRegistration', fullName: 'Bank' }],
      externalServiceAction: action,
    }),
  });
}

const available: Action = { name: 'Bank.add', type: 'EXTERNAL_SERVICE', invalidAction: false, actionErrorDetail: null };

describe('External Service target action references', () => {
  it('does not infer action availability from registration existence', async () => {
    const result = await provider().resolve(
      ['ExternalServiceAction:Bank.add', 'ExternalServiceRegistration:Bank'],
      'org',
      '67.0'
    );
    expect(result.observations.map((item) => item.status)).to.deep.equal(['target-unknown', 'target-present']);
  });

  it('retains a local registration prerequisite even when the target action is available', async () => {
    const result = await provider(async () => available).resolve(
      ['ExternalServiceAction:Bank.add', 'ExternalServiceRegistration:Bank'],
      'org',
      '67.0'
    );
    const graph = new Map([
      ['Flow:Consumer', new Set(['ExternalServiceAction:Bank.add', 'ExternalServiceRegistration:Bank'])],
      ['ExternalServiceRegistration:Bank', new Set<string>()],
    ]);
    const projected = buildExecutionProjection(graph, result, {
      target: result.target,
      now: '2026-12-07T00:00:00.000Z',
    });
    expect([...projected.graph.get('Flow:Consumer')!]).to.deep.equal(['ExternalServiceRegistration:Bank']);
  });
  it('verifies exact available actions and independently observes their registration', async () => {
    const calls: string[] = [];
    const result = await provider(async (name) => {
      calls.push(name);
      return available;
    }).resolve(['ExternalServiceAction:Bank.add', 'ExternalServiceRegistration:Bank'], 'org', '67.0');
    expect(result.observations.map((item) => item.status)).to.deep.equal(['target-present', 'target-present']);
    expect(calls).to.deep.equal(['Bank.add']);
    expect(result.observations[0].evidence?.source).to.include('/actions/custom/externalService/Bank.add');
  });

  for (const response of [
    undefined,
    {},
    { ...available, name: 'Other.add' },
    { ...available, type: 'APEX' },
    { ...available, invalidAction: true },
    { ...available, invalidAction: undefined },
    { ...available, actionErrorDetail: 'Invalid operation' },
  ]) {
    it(`keeps unavailable or invalid action unresolved: ${JSON.stringify(response)}`, async () => {
      const result = await provider(async () => response).resolve(['ExternalServiceAction:Bank.add'], 'org', '67.0');
      expect(result.observations[0].status).to.equal('target-unknown');
    });
  }

  it('does not interpret lookup failures as proof of presence or absence', async () => {
    const result = await provider(async () => {
      throw new Error('NOT_FOUND');
    }).resolve(['ExternalServiceAction:Bank.add'], 'org', '67.0');
    expect(result.observations[0].status).to.equal('target-unknown');
  });

  it('rejects malformed identities before lookup', async () => {
    let calls = 0;
    const result = await provider(async () => {
      calls++;
      return available;
    }).resolve(['ExternalServiceAction:Bank.add/../delete', 'ExternalServiceAction:Unqualified'], 'org', '67.0');
    expect(result.observations.every((item) => item.status === 'target-unknown')).to.equal(true);
    expect(calls).to.equal(0);
  });
});
