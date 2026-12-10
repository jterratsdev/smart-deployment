import { expect } from 'chai';
import { describe, it } from 'mocha';
import { SfTargetReferenceProvider } from '../../../src/deployment/sf-target-reference-provider.js';
import type { TargetObjectDescription } from '../../../src/deployment/target-object-schema.js';
import type { TargetReportDescription } from '../../../src/deployment/target-report-projection.js';
import { buildExecutionProjection } from '../../../src/dependencies/reference-resolution.js';

const now = '2026-12-10T00:00:00.000Z';
const relation = 'ReportTypeRelationship:Activities:Opportunity.Activities';
const column = (field: string): string => `ReportTypeColumn:Activities:Opportunity.Activities:${field}`;
function fixture(): { report: TargetReportDescription; schemas: Map<string, TargetObjectDescription> } {
  const schemas = new Map<string, TargetObjectDescription>();
  schemas.set('Opportunity', {
    name: 'Opportunity',
    fields: [{ name: 'Id' }],
    childRelationships: [
      { relationshipName: 'Tasks', childSObject: 'Task', field: 'WhatId' },
      { relationshipName: 'Events', childSObject: 'Event', field: 'WhatId' },
    ],
  });
  for (const name of ['Task', 'Event'])
    schemas.set(name, {
      name,
      fields: [
        { name: 'WhatId', relationshipName: 'What', referenceTo: ['Account', 'Opportunity'] },
        { name: 'Id' },
        { name: 'Subject' },
        { name: 'ActivityDate' },
        { name: 'DB_Type__c' },
        { name: 'CreatedById', relationshipName: 'CreatedBy', referenceTo: ['User'] },
        { name: 'WhoId', relationshipName: 'Who', referenceTo: ['Contact', 'Lead'] },
        { name: 'OwnerId', relationshipName: 'Owner', referenceTo: ['User', name === 'Task' ? 'Group' : 'Calendar'] },
        { name: name === 'Task' ? 'Status' : 'DurationInMinutes' },
      ],
    });
  schemas.get('Event')!.fields.push({ name: 'ActivityDateTime' }, { name: 'IsAllDayEvent' });
  for (const name of ['User', 'Group', 'Calendar', 'Contact', 'Lead'])
    schemas.set(name, { name, fields: [{ name: 'Name', nameField: true }] });
  const report: TargetReportDescription = {
    attributes: { reportType: 'Activities__c' },
    reportMetadata: { reportType: { type: 'Activities__c' } },
    reportTypeMetadata: {
      objects: [{ apiName: 'Opportunity' }, { apiName: 'Activity' }],
      apiCustomReportTypeDetail: {
        apiName: 'Activities',
        objects: [
          { entityApiName: 'Opportunity', joinType: 'root' },
          { entityApiName: 'Activity', joinType: 'inner', foreignKeyField: 'What' },
        ],
      },
      categories: [{ columns: {} }],
    },
  };
  const columns = report.reportTypeMetadata.categories[0].columns;
  columns['Activity.ActivityTimeOnly'] = {
    entityColumnName: 'Activity.ActivityDate',
    fullyQualifiedName: 'Activity.ActivityTimeOnly',
    isCustom: false,
    isLookup: false,
    dataType: 'time',
  };
  for (const field of ['Id', 'Subject', 'Status', 'DurationInMinutes', 'DB_Type__c', 'IsTask'])
    columns[`Activity.${field}`] = {
      entityColumnName: `Activity.${field}`,
      fullyQualifiedName: `Activity.${field}`,
      isCustom: field.endsWith('__c'),
      isLookup: field === 'Subject',
      dataType: field === 'IsTask' ? 'boolean' : 'string',
    };
  for (const [field, owner] of [
    ['CreatedBy', 'User'],
    ['Who', 'Name'],
    ['Owner', 'Owner'],
  ])
    columns[`Activity.${field}.Name`] = {
      entityColumnName: `${owner}.Name`,
      fullyQualifiedName: `Activity.${field}.Name`,
      lookupParentEntity: owner,
      isCustom: false,
      isLookup: true,
      dataType: 'string',
    };
  return { report, schemas };
}
function resolver(value: ReturnType<typeof fixture>): SfTargetReferenceProvider {
  return new SfTargetReferenceProvider({
    now: () => now,
    connect: async () => ({
      identity: async () => ({ orgId: 'org', principal: 'user' }),
      tabs: async () => [],
      matchingRules: async () => ({ records: [], done: true }),
      reportDescribe: async () => value.report,
      describe: async (name) => {
        const schema = value.schemas.get(name);
        if (!schema) throw new Error('No Data API describe');
        return schema;
      },
    }),
  });
}
describe('Report Activity union tables', () => {
  it('proves both Task and Event joins without asserting an Activity Data API object', async () => {
    const result = await resolver(fixture()).resolve([relation, 'CustomObject:Activity'], 'org', '67.0');
    expect(result.observations.find((item) => item.reference === relation)!.status).to.equal('target-present');
    expect(result.observations.find((item) => item.reference === relation)!.boundReferences).to.include.members([
      'CustomField:Task.WhatId',
      'CustomField:Event.WhatId',
    ]);
    expect(result.observations.find((item) => item.reference === 'CustomObject:Activity')!.status).to.equal(
      'target-unknown'
    );
  });
  for (const [field, dependencies] of [
    ['Subject', ['Task.Subject', 'Event.Subject']],
    ['Status', ['Task.Status']],
    ['DurationInMinutes', ['Event.DurationInMinutes']],
    ['DB_Type__c', ['Activity.DB_Type__c', 'Task.DB_Type__c', 'Event.DB_Type__c']],
    ['CreatedBy', ['Task.CreatedById', 'Event.CreatedById', 'User.Name']],
    ['Who', ['Task.WhoId', 'Event.WhoId', 'Contact.Name', 'Lead.Name']],
    ['Owner', ['Task.OwnerId', 'Event.OwnerId', 'User.Name', 'Group.Name', 'Calendar.Name']],
    ['IsTask', ['Task.WhatId', 'Event.WhatId']],
    ['ActivityTimeOnly', ['Task.ActivityDate', 'Event.ActivityDate', 'Event.ActivityDateTime', 'Event.IsAllDayEvent']],
  ] as const)
    it(`binds ${field} to its concrete prerequisites`, async () => {
      const result = await resolver(fixture()).resolve([column(field)], 'org', '67.0');
      expect(result.observations[0].status).to.equal('target-present');
      expect(result.observations[0].boundReferences).to.include.members(
        dependencies.map((fieldName) => `CustomField:${fieldName}`)
      );
      const local = `CustomField:${dependencies[0]}`;
      const graph = new Map([
        ['ReportType:Activities', new Set([column(field)])],
        [local, new Set<string>()],
      ]);
      expect([
        ...buildExecutionProjection(graph, result, { target: result.target, now }).graph.get('ReportType:Activities')!,
      ]).to.include(local);
    });
  it('rejects a due-time alias without the concrete event time field', async () => {
    const value = fixture();
    value.schemas.get('Event')!.fields = value.schemas
      .get('Event')!
      .fields.filter((field) => field.name !== 'ActivityDateTime');
    const result = await resolver(value).resolve([column('ActivityTimeOnly')], 'org', '67.0');
    expect(result.observations[0].status).to.equal('target-unknown');
  });
  for (const mode of [
    'missing-event',
    'missing-parent-edge',
    'wrong-key',
    'wrong-target',
    'missing-custom-field',
    'wrong-column',
    'duplicate-key',
  ])
    it(`rejects ${mode}`, async () => {
      const value = fixture();
      if (mode === 'missing-event') value.schemas.delete('Event');
      if (mode === 'missing-parent-edge') value.schemas.get('Opportunity')!.childRelationships!.pop();
      if (mode === 'wrong-key')
        value.report.reportTypeMetadata.apiCustomReportTypeDetail.objects[1].foreignKeyField = 'Who';
      if (mode === 'wrong-target') value.schemas.get('Event')!.fields[0].referenceTo = ['Account'];
      if (mode === 'missing-custom-field')
        value.schemas.get('Event')!.fields = value.schemas
          .get('Event')!
          .fields.filter((field) => field.name !== 'DB_Type__c');
      if (mode === 'wrong-column')
        value.report.reportTypeMetadata.categories[0].columns['Activity.DB_Type__c'].entityColumnName =
          'Account.DB_Type__c';
      if (mode === 'duplicate-key')
        value.schemas
          .get('Event')!
          .fields.push({ name: 'OtherId', relationshipName: 'What', referenceTo: ['Opportunity'] });
      const result = await resolver(value).resolve([column('DB_Type__c')], 'org', '67.0');
      expect(result.observations[0].status).to.equal(mode === 'duplicate-key' ? 'ambiguous' : 'target-unknown');
    });
});
