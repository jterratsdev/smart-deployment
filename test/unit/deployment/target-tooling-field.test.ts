import { expect } from 'chai';
import { describe, it } from 'mocha';
import { SfTargetReferenceProvider } from '../../../src/deployment/sf-target-reference-provider.js';

describe('Tooling field target references', () => {
  it('keeps Data and Tooling schemas separate and leaves absent fields unresolved', async () => {
    const calls: string[] = [];
    const provider = new SfTargetReferenceProvider({
      connect: async () => ({
        identity: async () => ({ orgId: 'org', principal: 'user' }),
        tabs: async () => [],
        matchingRules: async () => ({ records: [], done: true }),
        describe: async (name) => {
          calls.push(`data:${name}`);
          return { name, fields: [{ name: 'Name' }] };
        },
        describeTooling: async (name) => {
          calls.push(`tooling:${name}`);
          return { name, fields: [{ name: 'Metadata' }] };
        },
      }),
    });
    const result = await provider.resolve(
      ['ToolingField:Flow.Metadata', 'ToolingField:Flow.Missing', 'CustomField:Flow.Metadata'],
      'org',
      '67.0'
    );
    expect(result.observations.map((item) => item.status)).to.deep.equal([
      'target-unknown',
      'target-present',
      'target-unknown',
    ]);
    expect(result.observations[1].evidence?.source).to.include('/tooling/sobjects/Flow/describe');
    expect(calls).to.have.members(['data:Flow', 'tooling:Flow']);
  });

  it('does not fall back to Data API when Tooling transport is unavailable', async () => {
    const provider = new SfTargetReferenceProvider({
      connect: async () => ({
        identity: async () => ({ orgId: 'org', principal: 'user' }),
        tabs: async () => [],
        matchingRules: async () => ({ records: [], done: true }),
        describe: async () => {
          throw new Error('Data API must not be used');
        },
      }),
    });
    expect((await provider.resolve(['ToolingField:Flow.Metadata'], 'org', '67.0')).observations[0].status).to.equal(
      'target-unknown'
    );
  });
});
