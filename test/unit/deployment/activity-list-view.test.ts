import { expect } from 'chai';
import { describe, it } from 'mocha';
import { listViewFilterReference } from '../../../src/dependencies/list-view-filter-reference.js';
import { SfTargetReferenceProvider } from '../../../src/deployment/sf-target-reference-provider.js';

describe('Activity list view filter evidence', () => {
  const columns = {
    TASK: {
      dataType: 'boolean',
      isCustom: false,
      isLookup: false,
      entityColumnName: 'Activity.IsTask',
      fullyQualifiedName: 'Activity.IsTask',
    },
    ACTIVITY_ID: { entityColumnName: 'Activity.Id', fullyQualifiedName: 'Activity.Id' },
    CLOSED: { dataType: 'boolean', isCustom: false, isLookup: false },
    DUE_DATE: {
      dataType: 'date',
      isCustom: false,
      isLookup: false,
      entityColumnName: 'Activity.ActivityDate',
      fullyQualifiedName: 'Activity.ActivityDate',
    },
  };
  async function resolve(task: boolean, mode = 'valid') {
    const filters = [
      { field: 'ACTIVITY.TASK', operation: 'equals', value: task ? '1' : '0' },
      ...(task ? [{ field: 'TASK.CLOSED', operation: 'equals', value: '0' }] : []),
      { field: 'TASK.DUE_DATE', operation: task ? 'lessThan' : 'greaterThan', value: task ? 'TOMORROW' : 'YESTERDAY' },
    ];
    const fullName = 'Activity.Example';
    let reads = 0;
    const provider = new SfTargetReferenceProvider({
      connect: async () => ({
        identity: async () => ({ orgId: 'org', principal: 'user' }),
        tabs: async () => [],
        matchingRules: async () => ({ records: [], done: true }),
        listViewMetadata: async () => ({
          fullName: mode === 'identity' ? 'Activity.Other' : fullName,
          filters,
          filterScope: ++reads > 1 && mode === 'changed' ? 'Team' : 'Mine',
        }),
        reportSchema: async () => ({
          attributes: { reportType: 'Activity' },
          reportMetadata: { reportType: { type: 'Activity' } },
          reportTypeMetadata: {
            objectRelationships: [{ primaryEntityField: 'ACTIVITY_ID' }],
            categories: [
              {
                columns:
                  mode === 'alias'
                    ? { ...columns, DUE_DATE: { ...columns.DUE_DATE, entityColumnName: 'Other.Date' } }
                    : columns,
              },
            ],
          },
        }),
        describe: async (name: string) => ({
          name,
          fields: [
            { name: 'Id' },
            { name: 'ActivityDate', type: mode === 'date' && name === 'Event' ? 'string' : 'date' },
            { name: 'IsClosed', type: mode === 'closed' ? 'string' : 'boolean' },
            { name: 'Status', type: 'picklist' },
          ],
        }),
      }),
    });
    const refs = filters.map((_, i) =>
      listViewFilterReference(fullName, { scope: mode === 'digest' ? 'Team' : 'Mine', logic: '', filters }, i)
    );
    return (await provider.resolve(refs, 'org', '67.0')).observations;
  }
  for (const task of [false, true])
    it('binds the full ' + (task ? 'task' : 'event') + ' filter set with concrete prerequisites', async () => {
      const results = await resolve(task);
      expect(results.every((r) => r.status === 'target-present')).to.equal(true);
      const refs = results.flatMap((r) => r.boundReferences ?? []);
      expect(refs).to.include.members([
        'CustomField:Task.Id',
        'CustomField:Event.Id',
        'CustomField:Task.ActivityDate',
        'CustomField:Event.ActivityDate',
      ]);
      if (task) expect(refs).to.include.members(['CustomField:Task.Status', 'CustomField:Task.IsClosed']);
    });
  for (const mode of ['identity', 'changed', 'digest', 'alias', 'date', 'closed'])
    it('blocks ' + mode + ' mismatch', async () => {
      expect((await resolve(true, mode)).some((r) => r.status !== 'target-present')).to.equal(true);
    });
});
