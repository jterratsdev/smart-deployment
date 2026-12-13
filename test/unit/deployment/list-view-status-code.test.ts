import { expect } from 'chai';
import { describe, it } from 'mocha';
import { createTargetListViewFilterObserver } from '../../../src/deployment/target-list-view-filter-observer.js';
import { listViewFilterReference } from '../../../src/dependencies/list-view-filter-reference.js';
import type { TargetObjectDescription } from '../../../src/deployment/target-object-schema.js';
import type { TargetListViewSnapshot } from '../../../src/deployment/target-list-view-snapshot.js';

for (const [owner, alias, fieldName, code, value] of [
  ['Order', 'ORDERS.STATUS_CODE', 'StatusCode', 'D', 'Draft'],
  ['Order', 'ORDERS.STATUS_CODE', 'StatusCode', 'A', 'Activated'],
  ['Contract', 'CONTRACT.STATUS_CODE', 'StatusCode', 'D', 'Draft'],
  ['Contract', 'CONTRACT.STATUS_CODE', 'StatusCode', 'P', 'InApproval'],
  ['Contract', 'CONTRACT.STATUS_CODE', 'StatusCode', 'A', 'Activated'],
  ['Knowledge__kav', 'PUBLISH_STATUS', 'PublishStatus', '1', 'Draft'],
  ['Knowledge__kav', 'PUBLISH_STATUS', 'PublishStatus', '2', 'Online'],
  ['Knowledge__kav', 'PUBLISH_STATUS', 'PublishStatus', '3', 'Archived'],
])
  describe(`List view ${owner} status code binding: ${code}`, () => {
    const fullName = `${owner}.AnyName`;
    const filters = [{ field: alias, operation: 'equals', value: code }];
    const reference = listViewFilterReference(fullName, { scope: 'Everything', logic: '', filters }, 0);
    const view: TargetListViewSnapshot = {
      fullName,
      owner,
      metadata: { fullName, filterScope: 'Everything', filters },
      runtime: {
        id: '00B000000000001',
        sobjectType: owner,
        columns: [],
        whereCondition: { field: fieldName, operator: 'equals', values: [`'${value}'`] },
      },
    };
    const field = { name: fieldName, type: 'picklist', picklistValues: [{ active: true, value }] };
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
      const result = await observe({ name: owner, fields: [field] });
      expect(result.status).to.equal('target-present');
      expect(result.boundReferences).to.deep.equal([`CustomObject:${owner}`, `CustomField:${owner}.${fieldName}`]);
    });
    for (const schema of [
      { name: 'Account', fields: [field] },
      { name: owner, fields: [] },
      { name: owner, fields: [{ ...field, type: 'string' }] },
      { name: owner, fields: [{ ...field, picklistValues: [{ active: false, value }] }] },
      { name: owner, fields: [{ ...field, picklistValues: [{ active: true, value: code, label: value }] }] },
    ])
      it(`rejects unverified schema ${JSON.stringify(schema)}`, async () => {
        expect((await observe(schema)).status).to.equal('target-unknown');
      });
    it('rejects changed filters, wrong runtime fields and changed native values', async () => {
      const schema = { name: owner, fields: [field] };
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
              whereCondition: { field: fieldName, operator: 'equals', values: ["'UnexpectedStatus'"] },
            },
          })
        ).status
      ).to.equal('target-unknown');
    });
  });
