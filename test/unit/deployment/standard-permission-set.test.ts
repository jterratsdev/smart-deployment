import { expect } from 'chai';
import { describe, it } from 'mocha';
import {
  createTargetStandardPermissionSetObserver,
  type TargetStandardPermissionSet,
} from '../../../src/deployment/target-standard-permission-set-observer.js';
import { SfTargetReferenceProvider } from '../../../src/deployment/sf-target-reference-provider.js';
import { buildExecutionProjection } from '../../../src/dependencies/reference-resolution.js';
import type { ReferenceEvidence } from '../../../src/types/reference-resolution.js';

const evidence: ReferenceEvidence = {
  orgId: 'org',
  principal: 'user',
  apiVersion: '67.0',
  resolver: 'test',
  source: 'PermissionSet lookup',
  observedAt: '2026-12-03T00:00:00.000Z',
  completeness: 'positive-only',
};
const record: TargetStandardPermissionSet = {
  Name: 'StandardSet',
  NamespacePrefix: 'force',
  IsOwnedByProfile: false,
  Type: 'Standard',
};
const reference = 'PermissionSet:force__StandardSet';

describe('Standard permission set target references', () => {
  it('matches exact names and namespaces with one request per identity', async () => {
    const requests: Array<[string, string | null]> = [];
    const observe = createTargetStandardPermissionSetObserver(async (name, namespace) => {
      requests.push([name, namespace]);
      return [{ ...record, Name: name, NamespacePrefix: namespace }];
    });
    const results = await Promise.all([
      observe(reference, evidence),
      observe(reference, evidence),
      observe('PermissionSet:StandardSet', evidence),
    ]);
    expect(results.every((r) => r.status === 'target-present')).to.equal(true);
    expect(requests).to.deep.equal([
      ['StandardSet', 'force'],
      ['StandardSet', null],
    ]);
  });

  it('rejects absent, ambiguous, mismatched, profile-owned and nonstandard sets', async () => {
    const cases: Array<{ records: TargetStandardPermissionSet[]; status: string }> = [
      { records: [], status: 'target-unknown' },
      { records: [record, record], status: 'ambiguous' },
      ...[
        { Name: 'Other' },
        { NamespacePrefix: null },
        { IsOwnedByProfile: true },
        { Type: 'Group' },
        { Type: 'Muting' },
        { Type: 'Regular' },
      ].map((overrides) => ({ records: [{ ...record, ...overrides }], status: 'target-unknown' })),
    ];
    await Promise.all(
      cases.map(async (item) => {
        const observe = createTargetStandardPermissionSetObserver(async () => item.records);
        expect((await observe(reference, evidence)).status).to.equal(item.status);
      })
    );
  });

  it('does not query malformed references and keeps unavailable lookups unknown', async () => {
    let calls = 0;
    const observe = createTargetStandardPermissionSetObserver(async () => {
      calls++;
      throw new Error('private failure');
    });
    await Promise.all(
      [
        'PermissionSet:../bad',
        'PermissionSet:force__',
        "PermissionSet:quote'name",
        'MutingPermissionSet:force__StandardSet',
      ].map(async (ref) => {
        expect((await observe(ref, evidence)).status).to.equal('target-unknown');
      })
    );
    expect(calls).to.equal(0);
    const result = await observe(reference, evidence);
    expect(result.status).to.equal('target-unknown');
    expect(JSON.stringify(result)).not.to.include('private failure');
  });

  it('routes provider observations while preserving local permission set prerequisites', async () => {
    const provider = new SfTargetReferenceProvider({
      now: () => evidence.observedAt,
      connect: async () => ({
        identity: async () => ({ orgId: 'org', principal: 'user' }),
        describe: async (name) => ({ name, fields: [] }),
        tabs: async () => [],
        matchingRules: async () => ({ records: [], done: true }),
        standardPermissionSet: async () => [record],
      }),
    });
    const report = await provider.resolve([reference], 'org', '67.0');
    expect(report.observations[0].status).to.equal('target-present');
    const graph = new Map([['PermissionSetGroup:Seller', new Set([reference])]]);
    const context = { target: report.target, now: evidence.observedAt };
    expect(buildExecutionProjection(graph, report, context).graph.get('PermissionSetGroup:Seller')?.size).to.equal(0);
    graph.set(reference, new Set());
    expect(
      buildExecutionProjection(graph, report, context).graph.get('PermissionSetGroup:Seller')?.has(reference)
    ).to.equal(true);
  });
});
