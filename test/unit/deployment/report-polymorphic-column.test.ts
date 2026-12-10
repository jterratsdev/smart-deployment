import { expect } from 'chai';
import { describe, it } from 'mocha';
import { SfTargetReferenceProvider } from '../../../src/deployment/sf-target-reference-provider.js';
import type { TargetObjectDescription } from '../../../src/deployment/target-object-schema.js';
import type { TargetReportDescription } from '../../../src/deployment/target-report-projection.js';

function fixture(): { report: TargetReportDescription; schemas: Map<string, TargetObjectDescription> } {
  const report: TargetReportDescription = {
    attributes: { reportType: 'WorkItems__c' },
    reportMetadata: { reportType: { type: 'WorkItems__c' } },
    reportTypeMetadata: {
      objects: [{ apiName: 'FlowOrchestrationStepInstance' }, { apiName: 'FlowOrchestrationWorkItem' }],
      apiCustomReportTypeDetail: {
        apiName: 'WorkItems',
        objects: [
          { entityApiName: 'FlowOrchestrationStepInstance', joinType: 'root' },
          { entityApiName: 'FlowOrchestrationWorkItem', joinType: 'inner', foreignKeyField: 'StepInstance' },
        ],
      },
      categories: [{ columns: {} }],
    },
  };
  for (const owner of ['User', 'Group'])
    report.reportTypeMetadata.categories[0].columns[`FlowOrchestrationWorkItem.Assignee.${owner}.Name`] = {
      entityColumnName: `${owner}.Name`,
      fullyQualifiedName: `FlowOrchestrationWorkItem.Assignee.${owner}.Name`,
      lookupParentEntity: owner,
      isCustom: false,
      isLookup: true,
      dataType: 'string',
    };
  return {
    report,
    schemas: new Map([
      [
        'FlowOrchestrationStepInstance',
        {
          name: 'FlowOrchestrationStepInstance',
          fields: [{ name: 'Id' }],
          childRelationships: [
            {
              relationshipName: 'FlowOrchestrationWorkItems',
              childSObject: 'FlowOrchestrationWorkItem',
              field: 'StepInstanceId',
            },
          ],
        },
      ],
      [
        'FlowOrchestrationWorkItem',
        {
          name: 'FlowOrchestrationWorkItem',
          fields: [
            {
              name: 'StepInstanceId',
              relationshipName: 'StepInstance',
              referenceTo: ['FlowOrchestrationStepInstance'],
            },
            { name: 'AssigneeId', relationshipName: 'Assignee', referenceTo: ['Group', 'Group', 'User'] },
          ],
        },
      ],
      ['User', { name: 'User', fields: [{ name: 'Name', nameField: true }] }],
      ['Group', { name: 'Group', fields: [{ name: 'Name', nameField: true }] }],
    ]),
  };
}
async function resolve(value: ReturnType<typeof fixture>, owner: string) {
  const provider = new SfTargetReferenceProvider({
    connect: async () => ({
      identity: async () => ({ orgId: 'org', principal: 'user' }),
      tabs: async () => [],
      matchingRules: async () => ({ records: [], done: true }),
      reportDescribe: async () => value.report,
      describe: async (name) => {
        const schema = value.schemas.get(name);
        if (!schema) throw new Error('Missing describe');
        return schema;
      },
    }),
  });
  return provider.resolve(
    [`ReportTypeColumn:WorkItems:FlowOrchestrationStepInstance.FlowOrchestrationWorkItems:Assignee.${owner}`],
    'org',
    '67.0'
  );
}
describe('Typed polymorphic report lookup columns', () => {
  for (const owner of ['User', 'Group'])
    it(`binds the explicitly selected ${owner} target`, async () => {
      const result = await resolve(fixture(), owner);
      expect(result.observations[0].status).to.equal('target-present');
      expect(result.observations[0].boundReferences).to.include.members([
        'CustomField:FlowOrchestrationWorkItem.StepInstanceId',
        'CustomField:FlowOrchestrationWorkItem.AssigneeId',
        `CustomObject:${owner}`,
        `CustomField:${owner}.Name`,
      ]);
    });
  for (const mode of [
    'missing-target',
    'wrong-owner',
    'missing-relationship',
    'missing-type',
    'duplicate-field',
    'duplicate-column',
  ])
    it(`rejects ${mode}`, async () => {
      const value = fixture();
      if (mode === 'missing-target') value.schemas.delete('User');
      if (mode === 'wrong-owner')
        value.report.reportTypeMetadata.categories[0].columns[
          'FlowOrchestrationWorkItem.Assignee.User.Name'
        ].lookupParentEntity = 'Group';
      if (mode === 'missing-relationship')
        value.schemas.get('FlowOrchestrationWorkItem')!.fields[1].relationshipName = null;
      if (mode === 'missing-type') value.schemas.get('FlowOrchestrationWorkItem')!.fields[1].referenceTo = ['Group'];
      if (mode === 'duplicate-field')
        value.schemas
          .get('FlowOrchestrationWorkItem')!
          .fields.push({ name: 'OtherId', relationshipName: 'Assignee', referenceTo: ['User'] });
      if (mode === 'duplicate-column')
        value.report.reportTypeMetadata.categories.push(value.report.reportTypeMetadata.categories[0]);
      expect((await resolve(value, 'User')).observations[0].status).to.equal(
        mode.startsWith('duplicate') ? 'ambiguous' : 'target-unknown'
      );
    });
});
