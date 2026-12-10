import { expect } from 'chai';
import { describe, it } from 'mocha';
import { SfTargetReferenceProvider } from '../../../src/deployment/sf-target-reference-provider.js';
import type { TargetObjectDescription } from '../../../src/deployment/target-object-schema.js';
import type { TargetReportDescription } from '../../../src/deployment/target-report-projection.js';
import { buildExecutionProjection } from '../../../src/dependencies/reference-resolution.js';

const root = 'ConversationDefinitionSession';
const now = '2026-12-10T00:00:00.000Z';
const reference = (field: string): string => `ReportTypeColumn:Sessions:${root}:${field}`;
function fixture() {
  const schemas = new Map<string, TargetObjectDescription>([
    [
      root,
      {
        name: root,
        fields: [
          { name: 'ConversationDefinitionId', relationshipName: 'ConversationDefinition', referenceTo: ['BotVersion'] },
        ],
        childRelationships: [
          { childSObject: 'ConvDefSessionMetric', field: 'ParentId', relationshipName: 'ConvDefSessionMetrics' },
        ],
      },
    ],
    [
      'BotVersion',
      {
        name: 'BotVersion',
        fields: [{ name: 'BotDefinitionId', relationshipName: 'BotDefinition', referenceTo: ['BotDefinition'] }],
      },
    ],
    ['BotDefinition', { name: 'BotDefinition', fields: [{ name: 'MasterLabel' }] }],
    [
      'ConvDefSessionMetric',
      {
        name: 'ConvDefSessionMetric',
        fields: [{ name: 'ParentId', relationshipName: 'Parent', referenceTo: [root] }, { name: 'LastDialogName' }],
      },
    ],
  ]);
  const report: TargetReportDescription = {
    attributes: { reportType: 'Sessions__c' },
    reportMetadata: { reportType: { type: 'Sessions__c' } },
    reportTypeMetadata: {
      objects: [{ apiName: root }],
      apiCustomReportTypeDetail: { apiName: 'Sessions', objects: [{ entityApiName: root, joinType: 'root' }] },
      categories: [{ columns: {} }],
    },
  };
  for (const [field, owner] of [
    ['MasterLabel', 'BotDefinition'],
    ['LastDialogName', 'ConvDefSessionMetric'],
  ])
    report.reportTypeMetadata.categories[0].columns[`${root}.${field}`] = {
      fullyQualifiedName: `${root}.${field}`,
      entityColumnName: `${owner}.${field}`,
      isLookup: false,
      isCustom: false,
      dataType: 'string',
    };
  return { schemas, report };
}
function resolver(value: ReturnType<typeof fixture>) {
  return new SfTargetReferenceProvider({
    now: () => now,
    connect: async () => ({
      identity: async () => ({ orgId: 'org', principal: 'user' }),
      tabs: async () => [],
      matchingRules: async () => ({ records: [], done: true }),
      reportDescribe: async () => value.report,
      describe: async (name) => {
        const schema = value.schemas.get(name);
        if (!schema) throw new Error('Unavailable');
        return schema;
      },
    }),
  });
}
describe('Session report projected columns', () => {
  for (const [field, prerequisites] of [
    ['MasterLabel', [`${root}.ConversationDefinitionId`, 'BotVersion.BotDefinitionId', 'BotDefinition.MasterLabel']],
    ['LastDialogName', ['ConvDefSessionMetric.ParentId', 'ConvDefSessionMetric.LastDialogName']],
  ] as const)
    it(`binds ${field} and preserves local prerequisites without asserting a generic root field`, async () => {
      const generic = `CustomField:${root}.${field}`;
      const result = await resolver(fixture()).resolve([reference(field), generic], 'org', '67.0');
      const observed = result.observations.find((item) => item.reference === reference(field))!;
      expect(observed.status).to.equal('target-present');
      expect(observed.boundReferences).to.include.members(prerequisites.map((name) => `CustomField:${name}`));
      expect(result.observations.find((item) => item.reference === generic)!.status).to.equal('target-unknown');
      const local = `CustomField:${prerequisites[0]}`;
      const graph = new Map([
        ['ReportType:Sessions', new Set([reference(field)])],
        [local, new Set<string>()],
      ]);
      expect([
        ...buildExecutionProjection(graph, result, { target: result.target, now }).graph.get('ReportType:Sessions')!,
      ]).to.include(local);
    });
  for (const mode of [
    'wrong-report',
    'wrong-entity',
    'wrong-path',
    'missing-version',
    'wrong-reference',
    'duplicate-key',
    'missing-child-edge',
    'missing-metric-field',
  ])
    it(`rejects ${mode}`, async () => {
      const value = fixture();
      if (mode === 'wrong-report') value.report.attributes!.reportType = 'Other__c';
      if (mode === 'wrong-entity')
        value.report.reportTypeMetadata.categories[0].columns[`${root}.MasterLabel`].entityColumnName =
          'Account.MasterLabel';
      if (mode === 'wrong-path')
        value.report.reportTypeMetadata.categories[0].columns[`${root}.MasterLabel`].fullyQualifiedName =
          'Other.MasterLabel';
      if (mode === 'missing-version') value.schemas.delete('BotVersion');
      if (mode === 'wrong-reference') value.schemas.get(root)!.fields[0].referenceTo = ['Account'];
      if (mode === 'duplicate-key') value.schemas.get(root)!.fields.push(value.schemas.get(root)!.fields[0]);
      if (mode === 'missing-child-edge') value.schemas.get(root)!.childRelationships = [];
      if (mode === 'missing-metric-field') value.schemas.get('ConvDefSessionMetric')!.fields.pop();
      const field =
        mode.startsWith('missing-child') || mode === 'missing-metric-field' ? 'LastDialogName' : 'MasterLabel';
      const result = await resolver(value).resolve([reference(field)], 'org', '67.0');
      expect(result.observations[0].status).to.equal(mode === 'duplicate-key' ? 'ambiguous' : 'target-unknown');
    });
});
