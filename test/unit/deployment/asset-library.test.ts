import { expect } from 'chai';
import { describe, it } from 'mocha';
import { createTargetAssetLibraryObserver } from '../../../src/deployment/target-asset-library-observer.js';
import { SfTargetReferenceProvider } from '../../../src/deployment/sf-target-reference-provider.js';
import { buildExecutionProjection } from '../../../src/dependencies/reference-resolution.js';

const reference = 'ContentAssetLink:workspace:sfdc_asset_company_assets';
const record = { Id: '058000000000001', DeveloperName: 'sfdc_asset_company_assets' };
const evidence = {
  orgId: 'org',
  principal: 'user',
  apiVersion: '67.0',
  resolver: 'test',
  source: 'test',
  observedAt: '2026-12-03T00:00:00.000Z',
  completeness: 'positive-only' as const,
};

describe('Target asset library identity', () => {
  it('requires exact DeveloperName and library ID with a per-observer lookup cache', async () => {
    let calls = 0;
    const observe = createTargetAssetLibraryObserver(async () => {
      calls++;
      return [record];
    });
    const results = await Promise.all([observe(reference, evidence), observe(reference, evidence)]);
    expect(results.every((r) => r.status === 'target-present')).to.equal(true);
    expect(calls).to.equal(1);
    expect((await observe('ContentAssetLink:workspace:OtherLibrary', evidence)).status).to.equal('target-unknown');
    expect((await observe('ContentAssetLink:network:sfdc_asset_company_assets', evidence)).status).to.equal(
      'target-unknown'
    );
    expect(calls).to.equal(1);
  });

  it('retains unknown or ambiguous outcomes for missing, mismatched and inaccessible identities', async () => {
    const cases = [[], [{ ...record, DeveloperName: 'Other' }], [{ ...record, Id: '001000000000001' }]];
    await Promise.all(
      cases.map(async (records) => {
        expect((await createTargetAssetLibraryObserver(async () => records)(reference, evidence)).status).to.equal(
          'target-unknown'
        );
      })
    );
    expect((await createTargetAssetLibraryObserver(async () => [record, record])(reference, evidence)).status).to.equal(
      'ambiguous'
    );
    const result = await createTargetAssetLibraryObserver(async () => {
      throw new Error('private detail');
    })(reference, evidence);
    expect(result.status).to.equal('target-unknown');
    expect(JSON.stringify(result)).not.to.include('private detail');
  });

  it('resolves the library through the provider without removing local network prerequisites', async () => {
    const provider = new SfTargetReferenceProvider({
      now: () => evidence.observedAt,
      connect: async () => ({
        identity: async () => ({ orgId: 'org', principal: 'user' }),
        describe: async (name) => ({ name, fields: [] }),
        tabs: async () => [],
        matchingRules: async () => ({ records: [], done: true }),
        assetLibrary: async () => [record],
      }),
    });
    const report = await provider.resolve([reference], 'org', '67.0');
    expect(report.observations[0].status).to.equal('target-present');
    const graph = new Map([
      ['ContentAsset:Logo', new Set([reference, 'Network:Site'])],
      ['Network:Site', new Set<string>()],
    ]);
    const projected = buildExecutionProjection(graph, report, { target: report.target, now: evidence.observedAt });
    expect([...projected.graph.get('ContentAsset:Logo')!]).to.deep.equal(['Network:Site']);
  });
});
