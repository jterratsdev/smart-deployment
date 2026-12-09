import { mock } from 'node:test';
import { expect } from 'chai';
import { describe, it } from 'mocha';
import { SfTargetReferenceProvider } from '../../../src/deployment/sf-target-reference-provider.js';
import { buildExecutionProjection } from '../../../src/dependencies/reference-resolution.js';
import { DependencyGraphBuilder } from '../../../src/dependencies/dependency-graph-builder.js';
import { resolveAnalysisReferences } from '../../../src/analysis/reference-resolution-service.js';

const now = '2026-12-09T00:00:00.000Z';
const reference = 'ReportTypeColumn:UserDetails:User:SuOrgAdminExpirationDate';
const field = 'CustomField:User.SuOrgAdminExpirationDate';
const report = () => ({
  attributes: { reportType: 'UserDetails__c' },
  reportMetadata: { reportType: { type: 'UserDetails__c' } },
  reportTypeMetadata: {
    objects: [{ apiName: 'User' }],
    apiCustomReportTypeDetail: {
      apiName: 'UserDetails',
      objects: [{ entityApiName: 'User', joinType: 'root' }],
    },
    categories: [
      {
        columns: {
          'User.SuOrgAdminExpirationDate': {
            entityColumnName: 'User.SuOrgAdminExpirationDate',
            fullyQualifiedName: 'User.SuOrgAdminExpirationDate',
            isCustom: false,
            isLookup: false,
            dataType: 'date',
          },
        },
      },
    ],
  },
});
type Report = ReturnType<typeof report>;
const provider = (lookup?: () => Promise<Report>) =>
  new SfTargetReferenceProvider({
    now: () => now,
    connect: async () => ({
      identity: async () => ({ orgId: 'org', principal: 'user' }),
      tabs: async () => [],
      matchingRules: async () => ({ records: [], done: true }),
      describe: async (name) => ({ name, fields: [{ name: 'Id' }] }),
      reportDescribe: lookup,
    }),
  });

describe('Analytics-only standard root report columns', () => {
  it('does not bypass an excluded local field with target Analytics evidence', async () => {
    mock.timers.enable({ now: Date.parse(now), apis: ['Date'] });
    try {
      const builder = new DependencyGraphBuilder();
      builder.addComponent({
        type: 'ReportType',
        name: 'UserDetails',
        filePath: '',
        dependencies: new Set([reference]),
        dependents: new Set(),
        priorityBoost: 0,
      });
      const analysis = builder.build();
      analysis.scopeExcludedLocalReferences = [field];
      const result = await resolveAnalysisReferences(analysis, {
        targetOrg: 'org',
        apiVersion: '67.0',
        provider: provider(async () => report()),
      });
      expect([...result.executionGraph!.get('ReportType:UserDetails')!]).to.deep.equal([reference]);
    } finally {
      mock.timers.reset();
    }
  });

  it('accepts an exact native column only as a report prerequisite and preserves local field ordering', async () => {
    const result = await provider(async () => report()).resolve([reference, field], 'org', '67.0');
    const observation = result.observations.find((item) => item.reference === reference)!;
    expect(observation.status).to.equal('target-present');
    expect(observation.boundReferences).to.include.members(['CustomObject:User', field]);
    expect(observation.evidence?.source).to.include('/analytics/reportTypes/UserDetails__c');
    const graph = new Map([
      ['ReportType:UserDetails', new Set([reference])],
      ['ApexClass:Consumer', new Set([field])],
    ]);
    const projected = buildExecutionProjection(graph, result, { target: result.target, now }).graph;
    expect([...projected.get('ReportType:UserDetails')!]).to.deep.equal([]);
    expect([...projected.get('ApexClass:Consumer')!]).to.deep.equal([field]);
    graph.set(field, new Set());
    expect([
      ...buildExecutionProjection(graph, result, { target: result.target, now }).graph.get('ReportType:UserDetails')!,
    ]).to.deep.equal([field]);
  });

  const invalid: Array<[string, (value: Report) => void]> = [
    [
      'wrong API identity',
      (value) => {
        Object.assign(value.attributes, { reportType: 'Other__c' });
      },
    ],
    [
      'wrong metadata identity',
      (value) => {
        Object.assign(value.reportMetadata.reportType, { type: 'Other__c' });
      },
    ],
    [
      'wrong custom type',
      (value) => {
        Object.assign(value.reportTypeMetadata.apiCustomReportTypeDetail, { apiName: 'Other' });
      },
    ],
    [
      'wrong root',
      (value) => {
        Object.assign(value.reportTypeMetadata.objects[0], { apiName: 'Contact' });
      },
    ],
    [
      'wrong entity',
      (value) => {
        Object.assign(value.reportTypeMetadata.apiCustomReportTypeDetail.objects[0], { entityApiName: 'Contact' });
      },
    ],
    [
      'nonroot join',
      (value) => {
        Object.assign(value.reportTypeMetadata.apiCustomReportTypeDetail.objects[0], { joinType: 'inner' });
      },
    ],
    [
      'different binding',
      (value) => {
        Object.assign(value.reportTypeMetadata.categories[0].columns['User.SuOrgAdminExpirationDate'], {
          entityColumnName: 'User.Other',
        });
      },
    ],
    [
      'different path',
      (value) => {
        Object.assign(value.reportTypeMetadata.categories[0].columns['User.SuOrgAdminExpirationDate'], {
          fullyQualifiedName: 'User.Other',
        });
      },
    ],
    [
      'custom column',
      (value) => {
        Object.assign(value.reportTypeMetadata.categories[0].columns['User.SuOrgAdminExpirationDate'], {
          isCustom: true,
        });
      },
    ],
    [
      'lookup column',
      (value) => {
        Object.assign(value.reportTypeMetadata.categories[0].columns['User.SuOrgAdminExpirationDate'], {
          isLookup: true,
        });
      },
    ],
    [
      'missing column',
      (value) => {
        Object.assign(value.reportTypeMetadata, { categories: [] });
      },
    ],
  ];
  for (const [name, mutate] of invalid)
    it(`keeps ${name} unresolved`, async () => {
      const value = report();
      mutate(value);
      const result = await provider(async () => value).resolve([reference], 'org', '67.0');
      expect(result.observations[0].status).to.equal('target-unknown');
    });

  it('keeps duplicate native columns ambiguous', async () => {
    const value = report();
    value.reportTypeMetadata.categories.push(value.reportTypeMetadata.categories[0]);
    const result = await provider(async () => value).resolve([reference], 'org', '67.0');
    expect(result.observations[0].status).to.equal('ambiguous');
  });

  it('fails closed for absent or failed Analytics access', async () => {
    const results = await Promise.all([
      provider().resolve([reference], 'org', '67.0'),
      provider(async () => {
        throw new Error('API quota exceeded');
      }).resolve([reference], 'org', '67.0'),
    ]);
    expect(results.every((result) => result.observations[0].status === 'target-unknown')).to.equal(true);
  });

  it('does not use Analytics fallback for custom fields, custom objects or related tables', async () => {
    let calls = 0;
    const resolver = provider(async () => {
      calls++;
      return report();
    });
    const result = await resolver.resolve(
      [
        'ReportTypeColumn:UserDetails:User:Hidden__c',
        'ReportTypeColumn:UserDetails:User__c:SuOrgAdminExpirationDate',
        'ReportTypeColumn:UserDetails:User.Children:SuOrgAdminExpirationDate',
      ],
      'org',
      '67.0'
    );
    expect(result.observations.every((item) => item.status === 'target-unknown')).to.equal(true);
    // The related-table binder may inspect the report; the direct custom roots must not.
    expect(calls).to.be.at.most(1);
  });
});
