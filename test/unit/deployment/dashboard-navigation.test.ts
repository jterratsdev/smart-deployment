import { expect } from 'chai';
import { describe, it } from 'mocha';
import { SfTargetReferenceProvider } from '../../../src/deployment/sf-target-reference-provider.js';
import { buildExecutionProjection } from '../../../src/dependencies/reference-resolution.js';

const id = '01Z000000000001EAA';
const ref = 'DashboardNavigation:%2F' + id;
const now = '2026-12-13T00:00:00Z';
const row = { Id: id, DeveloperName: 'Details', Folder: { DeveloperName: 'Sales', ParentId: null } };
function provider(
  rows: Array<{ Id: string; DeveloperName: string; Folder: { DeveloperName: string; ParentId: string | null } }>,
  done = true
): SfTargetReferenceProvider {
  return new SfTargetReferenceProvider({
    now: () => now,
    connect: async () => ({
      identity: async () => ({ orgId: 'org', principal: 'user' }),
      describe: async (name) => ({ name, fields: [] }),
      tabs: async () => [],
      matchingRules: async () => ({ records: [], done: true }),
      dashboardById: async (key: string) => ({ records: key === id ? rows : [], done }),
    }),
  });
}
describe('Dashboard navigation', () => {
  it('keeps a local dashboard prerequisite for an exact destination', async () => {
    const report = await provider([row]).resolve([ref], 'org', '67.0');
    const node = 'Dashboard:Sales/Summary';
    const detail = 'Dashboard:Sales/Details';
    const graph = new Map([
      [node, new Set([ref])],
      [detail, new Set<string>()],
    ]);
    expect([...buildExecutionProjection(graph, report, { target: report.target, now }).graph.get(node)!]).to.deep.equal(
      [detail]
    );
  });
  it('rejects stale, incomplete, duplicate, nested and malformed targets', async () => {
    const checks = [
      provider([]),
      provider([row], false),
      provider([row, row]),
      provider([{ ...row, Id: id.toLowerCase() }]),
      provider([{ ...row, Folder: { ...row.Folder, ParentId: 'parent' } }]),
      provider([{ ...row, DeveloperName: '../X' }]),
    ];
    await Promise.all(
      checks.map(async (p) =>
        expect((await p.resolve([ref], 'org', '67.0')).observations[0].status).not.to.equal('target-present')
      )
    );
    const invalid = await provider([row]).resolve(
      [ref + '%2Fedit', 'DashboardNavigation:https%3A%2F%2Fexample.com'],
      'org',
      '67.0'
    );
    expect(invalid.observations.every((o) => o.status !== 'target-present')).to.equal(true);
  });
});
