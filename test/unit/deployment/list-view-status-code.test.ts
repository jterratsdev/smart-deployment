import { expect } from 'chai';
import { describe, it } from 'mocha';
import { createTargetListViewFilterObserver } from '../../../src/deployment/target-list-view-filter-observer.js';
import { listViewFilterReference } from '../../../src/dependencies/list-view-filter-reference.js';
import type { TargetObjectDescription } from '../../../src/deployment/target-object-schema.js';
import type { TargetListViewSnapshot } from '../../../src/deployment/target-list-view-snapshot.js';

for (const [code, value] of [
  ['D', 'Draft'],
  ['A', 'Activated'],
])
  describe(`List view Order status code binding: ${code}`, () => {
    const filters = [{ field: 'ORDERS.STATUS_CODE', operation: 'equals', value: code }];
    const reference = listViewFilterReference('Order.AnyName', { scope: 'Everything', logic: '', filters }, 0);
    const view: TargetListViewSnapshot = {
      fullName: 'Order.AnyName',
      owner: 'Order',
      metadata: { fullName: 'Order.AnyName', filterScope: 'Everything', filters },
      runtime: {
        id: '00B000000000001',
        sobjectType: 'Order',
        columns: [],
        whereCondition: { field: 'StatusCode', operator: 'equals', values: [`'${value}'`] },
      },
    };
    const field = { name: 'StatusCode', type: 'picklist', picklistValues: [{ active: true, value }] };
    async function observe(schema: TargetObjectDescription, snapshot = view) {
      return createTargetListViewFilterObserver(
        async () => schema,
        async () => snapshot
      )(reference, {
        resolver: 'test',
        source: 'test',
        observedAt: '2026-12-10T00:00:00Z',
        apiVersion: '67.0',
        orgId: 'org',
        principal: 'user',
        completeness: 'positive-only',
      });
    }
    it('binds the verified internal code only with matching runtime and active schema value', async () => {
      const result = await observe({ name: 'Order', fields: [field] });
      expect(result.status).to.equal('target-present');
      expect(result.boundReferences).to.deep.equal(['CustomObject:Order', 'CustomField:Order.StatusCode']);
    });
    for (const schema of [
      { name: 'Account', fields: [field] },
      { name: 'Order', fields: [] },
      { name: 'Order', fields: [{ ...field, type: 'string' }] },
      { name: 'Order', fields: [{ ...field, picklistValues: [{ active: false, value }] }] },
      { name: 'Order', fields: [{ ...field, picklistValues: [{ active: true, value: code, label: value }] }] },
    ])
      it(`rejects unverified schema ${JSON.stringify(schema)}`, async () => {
        expect((await observe(schema)).status).to.equal('target-unknown');
      });
    it('rejects changed filters, wrong runtime fields and changed native values', async () => {
      const schema = { name: 'Order', fields: [field] };
      expect(
        (
          await observe(schema, {
            ...view,
            metadata: { ...view.metadata, filters: [{ ...filters[0], value: 'UNKNOWN' }] },
          })
        ).status
      ).to.equal('target-unknown');
      expect(
        (
          await observe(schema, {
            ...view,
            runtime: {
              ...view.runtime,
              whereCondition: { field: 'Status', operator: 'equals', values: [`'${value}'`] },
            },
          })
        ).status
      ).to.equal('target-unknown');
      expect(
        (
          await observe(schema, {
            ...view,
            runtime: {
              ...view.runtime,
              whereCondition: { field: 'StatusCode', operator: 'equals', values: ["'UnexpectedStatus'"] },
            },
          })
        ).status
      ).to.equal('target-unknown');
    });
  });
