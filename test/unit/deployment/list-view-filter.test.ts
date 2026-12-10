import { expect } from 'chai';
import { describe, it } from 'mocha';
import { listViewFilterReference } from '../../../src/dependencies/list-view-filter-reference.js';
import { SfTargetReferenceProvider } from '../../../src/deployment/sf-target-reference-provider.js';
import { createTargetListViewFilterObserver } from '../../../src/deployment/target-list-view-filter-observer.js';
import type { TargetListViewSnapshot } from '../../../src/deployment/target-list-view-snapshot.js';
import type { ReferenceEvidence } from '../../../src/types/reference-resolution.js';
import { buildExecutionProjection } from '../../../src/dependencies/reference-resolution.js';

describe('ListView filter binding', () => {
  const filters = [{ field: 'ACCOUNT.CREATED_DATE', operation: 'equals', value: 'THIS_WEEK' }];
  const ref = listViewFilterReference('Account.NewThisWeek', { scope: 'Everything', logic: '', filters }, 0);
  const evidence: ReferenceEvidence = {
    resolver: 'test',
    source: 'test',
    observedAt: '2026-12-04T12:00:00.000Z',
    apiVersion: '67.0',
    orgId: 'org',
    principal: 'user',
    completeness: 'positive-only',
  };
  const view: TargetListViewSnapshot = {
    fullName: 'Account.NewThisWeek',
    owner: 'Account',
    metadata: { fullName: 'Account.NewThisWeek', filterScope: 'Everything', filters },
    runtime: {
      id: '00B000000000001',
      sobjectType: 'Account',
      columns: [],
      whereCondition: { field: 'CreatedDate', operator: 'equals', values: ['THIS_WEEK'] },
    },
  };
  it('binds a uniquely matching date predicate to its native schema', async () => {
    const reference = listViewFilterReference('Account.NewThisWeek', { scope: 'Everything', logic: '', filters }, 0);
    const provider = new SfTargetReferenceProvider({
      connect: async () => ({
        identity: async () => ({ orgId: 'org', principal: 'user' }),
        tabs: async () => [],
        matchingRules: async () => ({ records: [], done: true }),
        describe: async () => ({ name: 'Account', fields: [{ name: 'CreatedDate' }] }),
        listViewSnapshot: async () => ({
          fullName: 'Account.NewThisWeek',
          owner: 'Account',
          metadata: { fullName: 'Account.NewThisWeek', filterScope: 'Everything', filters },
          runtime: {
            id: '00B000000000001',
            sobjectType: 'Account',
            columns: [],
            whereCondition: { field: 'CreatedDate', operator: 'equals', values: ['THIS_WEEK'] },
          },
        }),
      }),
    });
    const result = (await provider.resolve([reference], 'org', '67.0')).observations[0];
    expect(result.status).to.equal('target-present');
    expect(result.boundReferences).to.deep.equal(['CustomObject:Account', 'CustomField:Account.CreatedDate']);
  });

  for (const [value, literal] of [
    ['1', 'true'],
    ['0', 'false'],
    ['true', 'true'],
    ['false', 'false'],
  ])
    it(`binds boolean metadata ${value} to typed runtime ${literal}`, async () => {
      const booleanFilters = [{ field: 'CORE.USERS.ACTIVE', operation: 'equals', value }];
      const reference = listViewFilterReference(
        'User.ActiveUsers',
        { scope: 'Everything', logic: '', filters: booleanFilters },
        0
      );
      const snapshot: TargetListViewSnapshot = {
        fullName: 'User.ActiveUsers',
        owner: 'User',
        metadata: { fullName: 'User.ActiveUsers', filterScope: 'Everything', filters: booleanFilters },
        runtime: {
          id: '00B000000000001',
          sobjectType: 'User',
          columns: [],
          whereCondition: { field: 'IsActive', operator: 'equals', values: [literal] },
        },
      };
      const observe = (type?: string) =>
        createTargetListViewFilterObserver(
          async () => ({ name: 'User', fields: [{ name: 'IsActive', type }] }),
          async () => snapshot
        )(reference, evidence);
      expect((await observe('boolean')).boundReferences).to.deep.equal([
        'CustomObject:User',
        'CustomField:User.IsActive',
      ]);
      expect((await observe('int')).status).to.equal('target-unknown');
      expect((await observe('string')).status).to.equal('target-unknown');
      expect((await observe()).status).to.equal('target-unknown');
      snapshot.runtime.whereCondition = {
        field: 'IsActive',
        operator: 'equals',
        values: [literal === 'true' ? 'false' : 'true'],
      };
      expect((await observe('boolean')).status).to.equal('target-unknown');
    });

  it('keeps the local field prerequisite and does not mutate the source graph', async () => {
    const result = await createTargetListViewFilterObserver(
      async () => ({ name: 'Account', fields: [{ name: 'CreatedDate' }] }),
      async () => view
    )(ref, evidence);
    const graph = new Map([
      ['ListView:Account.NewThisWeek', new Set([ref])],
      ['CustomField:Account.CreatedDate', new Set<string>()],
    ]);
    const target = { orgId: 'org', principal: 'user', apiVersion: '67.0' };
    const projection = buildExecutionProjection(
      graph,
      { target, observations: [result] },
      { target, now: evidence.observedAt }
    );
    expect([...projection.graph.get('ListView:Account.NewThisWeek')!]).to.deep.equal([
      'CustomField:Account.CreatedDate',
    ]);
    expect([...graph.get('ListView:Account.NewThisWeek')!]).to.deep.equal([ref]);
  });

  const invalid: Array<[string, Partial<TargetListViewSnapshot>]> = [
    ['view identity', { fullName: 'Account.Other' }],
    ['owner identity', { owner: 'Lead' }],
    ['REST owner', { runtime: { ...view.runtime, sobjectType: 'Lead' } }],
    ['metadata identity', { metadata: { ...view.metadata, fullName: 'Account.Other' } }],
    ['source scope', { metadata: { ...view.metadata, filterScope: 'Mine' } }],
    ['filter logic', { metadata: { ...view.metadata, booleanFilter: 'NOT 1' } }],
    ['filter value', { metadata: { ...view.metadata, filters: [{ ...filters[0], value: 'LAST_WEEK' }] } }],
    ['missing operation', { metadata: { ...view.metadata, filters: [{ field: 'ACCOUNT.CREATED_DATE' }] } }],
    ['missing predicate', { runtime: { ...view.runtime, whereCondition: undefined } }],
  ];
  for (const [name, patch] of invalid) {
    it(`rejects changed or unverified ${name}`, async () => {
      const result = await createTargetListViewFilterObserver(
        async () => ({ name: 'Account', fields: [{ name: 'CreatedDate' }] }),
        async () => ({ ...view, ...patch })
      )(ref, evidence);
      expect(result.status).to.equal('target-unknown');
    });
  }

  it('leaves missing schema, unsupported references and unavailable transports unresolved', async () => {
    expect(
      (
        await createTargetListViewFilterObserver(
          async () => undefined,
          async () => view
        )(ref, evidence)
      ).status
    ).to.equal('target-unknown');
    expect((await createTargetListViewFilterObserver(async () => undefined)(ref, evidence)).status).to.equal(
      'target-unknown'
    );
    expect(
      (
        await createTargetListViewFilterObserver(
          async () => undefined,
          async () => view
        )('ListViewField:Account:ACCOUNT.CREATED_DATE', evidence)
      ).status
    ).to.equal('target-unknown');
  });
});
