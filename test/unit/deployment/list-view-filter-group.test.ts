import { expect } from 'chai';
import { describe, it } from 'mocha';
import { createTargetListViewFilterObserver } from '../../../src/deployment/target-list-view-filter-observer.js';
import { listViewFilterReference } from '../../../src/dependencies/list-view-filter-reference.js';
import type { TargetListViewSnapshot } from '../../../src/deployment/target-list-view-snapshot.js';

describe('List view indistinguishable boolean filter groups', () => {
  const filters = ['OPPORTUNITY.CLOSED', 'OPPORTUNITY.WON'].map((field) => ({
    field,
    operation: 'equals',
    value: '1',
  }));
  const conditions = ['IsWon', 'IsClosed'].map((field) => ({ field, operator: 'equals', values: ['true'] }));
  async function observe(index: number, runtimeConditions = conditions, fields = ['IsClosed', 'IsWon']) {
    const view: TargetListViewSnapshot = {
      fullName: 'Opportunity.Won',
      owner: 'Opportunity',
      metadata: { fullName: 'Opportunity.Won', filterScope: 'Everything', filters },
      runtime: {
        id: '00B000000000001',
        sobjectType: 'Opportunity',
        columns: [],
        whereCondition: { conjunction: 'and', conditions: runtimeConditions },
      },
    };
    return createTargetListViewFilterObserver(
      async () => ({ name: 'Opportunity', fields: fields.map((name) => ({ name, type: 'boolean' })) }),
      async () => view
    )(listViewFilterReference(view.fullName, { scope: 'Everything', logic: '', filters }, index), {
      resolver: 'test',
      source: 'test',
      observedAt: '2026-12-11T00:00:00Z',
      apiVersion: '67.0',
      orgId: 'org',
      principal: 'user',
      completeness: 'positive-only',
    });
  }
  it('retains every field for each member without relying on predicate order', async () => {
    for (const index of [0, 1]) {
      const result = await observe(index);
      expect(result.status).to.equal('target-present');
      expect(result.boundReferences).to.have.members([
        'CustomObject:Opportunity',
        'CustomField:Opportunity.IsClosed',
        'CustomField:Opportunity.IsWon',
      ]);
    }
  });
  it('rejects incomplete, extra, duplicate and changed predicates', async () => {
    for (const runtime of [
      conditions.slice(0, 1),
      [...conditions, { ...conditions[0], field: 'Other' }],
      [conditions[0], conditions[0]],
      [conditions[0], { ...conditions[1], values: ['false'] }],
    ]) {
      expect((await observe(0, runtime, ['IsWon', 'IsClosed', 'Other'])).status).not.to.equal('target-present');
    }
  });
  it('requires every schema field to be present and unique', async () => {
    expect((await observe(0, conditions, ['IsWon'])).status).not.to.equal('target-present');
    expect((await observe(0, conditions, ['IsWon', 'IsClosed', 'IsClosed'])).status).not.to.equal('target-present');
  });
});
