import { expect } from 'chai';
import { describe, it } from 'mocha';
import { SfTargetReferenceProvider } from '../../../src/deployment/sf-target-reference-provider.js';
import { buildExecutionProjection } from '../../../src/dependencies/reference-resolution.js';
import type { DependencyGraph } from '../../../src/types/dependency.js';
import type { TargetReportSchemaDescribe } from '../../../src/deployment/target-report-schema-observer.js';
import type { TargetReferenceConnection } from '../../../src/deployment/sf-target-reference-provider.js';

const now = '2026-12-03T00:00:00.000Z';
function provider(
  reportSchema: TargetReportSchemaDescribe,
  describeObject?: TargetReferenceConnection['describe']
): SfTargetReferenceProvider {
  return new SfTargetReferenceProvider({
    now: () => now,
    connect: async () => ({
      identity: async () => ({ orgId: '00D123', principal: '005123' }),
      describe: describeObject ?? (async (name) => ({ name, fields: [] })),
      tabs: async () => [],
      matchingRules: async () => ({ records: [], done: true }),
      reportSchema,
    }),
  });
}

describe('Analytics report schema evidence', () => {
  it('binds lookup shorthand only to the uniquely verified display-name column', async () => {
    await Promise.all(
      ['valid', 'wrong-target', 'not-name', 'polymorphic', 'wrong-path', 'not-lookup'].map(async (mode) => {
        const result = await provider(
          async (name) => ({
            attributes: { reportType: name },
            reportMetadata: { reportType: { type: name } },
            reportTypeMetadata: {
              apiCustomReportTypeDetail: {
                apiName: 'ScreenLogs',
                objects: [{ entityApiName: 'FlowInterviewLog', joinType: 'root' }],
              },
              categories: [
                {
                  columns: {
                    'FlowInterviewLog.CreatedBy.Name': {
                      fullyQualifiedName:
                        mode === 'wrong-path' ? 'Other.CreatedBy.Name' : 'FlowInterviewLog.CreatedBy.Name',
                      entityColumnName: 'User.Name',
                      isLookup: mode !== 'not-lookup',
                      lookupParentEntity: mode === 'wrong-target' ? 'Contact' : 'User',
                    },
                  },
                },
              ],
            },
          }),
          async (name) =>
            name === 'FlowInterviewLog'
              ? {
                  name,
                  fields: [
                    {
                      name: 'CreatedById',
                      relationshipName: 'CreatedBy',
                      referenceTo: mode === 'polymorphic' ? ['User', 'Group'] : ['User'],
                    },
                  ],
                }
              : { name, fields: [{ name: 'Name', nameField: mode !== 'not-name' }] }
        ).resolve(['ReportColumn:ScreenLogs__c:FlowInterviewLog%24CreatedBy'], 'org', '67.0');
        const observation = result.observations[0];
        expect(observation.status, mode).to.equal(mode === 'valid' ? 'target-present' : 'target-unknown');
        if (mode === 'valid')
          expect(observation.boundReferences).to.have.members([
            'CustomObject:FlowInterviewLog',
            'CustomField:FlowInterviewLog.CreatedById',
            'CustomObject:User',
            'CustomField:User.Name',
          ]);
      })
    );
  });

  it('proves generated single-object schemas and preserves their local object and field definitions', async () => {
    await Promise.all(
      ['valid', 'wrong-root', 'missing-object', 'missing-identity'].map(async (mode) => {
        const result = await provider(
          async (name) => ({
            attributes: { reportType: name },
            reportMetadata: { reportType: { type: name } },
            reportTypeMetadata: {
              objectRelationships: mode === 'missing-identity' ? [] : [{ primaryEntityField: 'CUST_ID' }],
              categories: [
                {
                  columns: {
                    CUST_ID: {
                      fullyQualifiedName: mode === 'wrong-root' ? 'Other__c.Id' : 'Property__c.Id',
                      entityColumnName: 'Property__c.Id',
                    },
                    'Property__c.Price__c': {
                      fullyQualifiedName: 'Property__c.Price__c',
                      entityColumnName: 'Property__c.Price__c',
                    },
                  },
                },
              ],
            },
          }),
          async (name) => {
            if (mode === 'missing-object') throw new Error('Object not visible');
            return { name, fields: [{ name: 'Id' }, { name: 'Price__c' }] };
          }
        ).resolve(
          ['ReportSchema:CustomEntity%24Property__c', 'ReportColumn:CustomEntity%24Property__c:Property__c.Price__c'],
          'org',
          '67.0'
        );
        expect(
          result.observations.map((o) => o.status),
          mode
        ).to.deep.equal(mode === 'valid' ? ['target-present', 'target-present'] : ['target-unknown', 'target-unknown']);
        if (mode !== 'valid') return;
        const graph: DependencyGraph = new Map([
          ['Report:Sales/Properties', new Set(result.observations.map((o) => o.reference))],
          ['CustomObject:Property__c', new Set()],
          ['CustomField:Property__c.Price__c', new Set()],
        ]);
        expect([
          ...buildExecutionProjection(graph, result, { target: result.target!, now }).graph.get(
            'Report:Sales/Properties'
          )!,
        ]).to.have.members(['CustomObject:Property__c', 'CustomField:Property__c.Price__c']);
      })
    );
  });

  it('resolves exact identities without discarding local schemas or unbound columns', async () => {
    const resolver = provider(async (name) => ({
      attributes: { reportType: name },
      reportMetadata: { reportType: { type: name } },
      reportTypeMetadata: { categories: [] },
    }));
    const result = await resolver.resolve(['ReportSchema:Accounts__c', 'ReportSchema:Opportunity'], 'org', '67.0');
    expect(result.observations.every((o) => o.status === 'target-present')).to.equal(true);
    const graph: DependencyGraph = new Map([
      [
        'Report:Sales/Accounts',
        new Set(['ReportSchema:Accounts__c', 'ReportType:Accounts', 'ReportColumn:Accounts__c:NAME']),
      ],
      ['ReportType:Accounts', new Set()],
    ]);
    expect([
      ...buildExecutionProjection(graph, result, { target: result.target!, now }).graph.get('Report:Sales/Accounts')!,
    ]).to.have.members(['ReportType:Accounts', 'ReportColumn:Accounts__c:NAME']);
    expect(result.observations[0].evidence?.source).to.equal('/services/data/v67.0/analytics/reportTypes/Accounts__c');
  });

  it('keeps mismatched, incomplete and unavailable schemas unknown', async () => {
    await Promise.all(
      ['attributes', 'metadata', 'categories', 'unavailable'].map(async (mode) => {
        const result = await provider(async (name) => {
          if (mode === 'unavailable') throw new Error('not visible');
          return {
            attributes: { reportType: mode === 'attributes' ? 'Other' : name },
            reportMetadata: { reportType: { type: mode === 'metadata' ? 'Other' : name } },
            reportTypeMetadata: mode === 'categories' ? {} : { categories: [] },
          };
        }).resolve(['ReportSchema:Opportunity'], 'org', '67.0');
        expect(result.observations[0].status, mode).to.equal('target-unknown');
      })
    );
  });

  it('does not query unsupported generated joins, unsafe identities or reuse evidence across targets', async () => {
    let calls = 0;
    const resolver = provider(async (name) => {
      if (++calls > 1) throw new Error('unavailable');
      return {
        attributes: { reportType: name },
        reportMetadata: { reportType: { type: name } },
        reportTypeMetadata: { categories: [] },
      };
    });
    const invalid = await resolver.resolve(
      [
        'ReportSchema:CustomEntity%24Property__c%40Other__c.Broker__c',
        'ReportSchema:../Opportunity',
        'ReportSchema:%ZZ',
      ],
      'org',
      '67.0'
    );
    expect(invalid.observations.every((o) => o.status === 'target-unknown')).to.equal(true);
    expect(calls).to.equal(0);
    expect((await resolver.resolve(['ReportSchema:Opportunity'], 'one', '67.0')).observations[0].status).to.equal(
      'target-present'
    );
    expect((await resolver.resolve(['ReportSchema:Opportunity'], 'two', '67.0')).observations[0].status).to.equal(
      'target-unknown'
    );
  });
});
