import { mock } from 'node:test';
import { expect } from 'chai';
import { describe, it } from 'mocha';
import { SfTargetReferenceProvider } from '../../../src/deployment/sf-target-reference-provider.js';
import type { TargetReportDescription } from '../../../src/deployment/target-report-projection.js';
import type { TargetObjectDescription } from '../../../src/deployment/target-object-schema.js';
import { DependencyGraphBuilder } from '../../../src/dependencies/dependency-graph-builder.js';
import { resolveAnalysisReferences } from '../../../src/analysis/reference-resolution-service.js';

const now = '2026-12-10T00:00:00.000Z';
const reference = 'ReportTypeColumn:NetworkLogins:Network:Site';
function fixture(): { report: TargetReportDescription; schemas: Map<string, TargetObjectDescription> } {
  return {
    report: {
      attributes: { reportType: 'NetworkLogins__c' },
      reportMetadata: { reportType: { type: 'NetworkLogins__c' } },
      reportTypeMetadata: {
        objects: [{ apiName: 'Network' }, { apiName: 'NetworkMember' }],
        apiCustomReportTypeDetail: {
          apiName: 'NetworkLogins',
          objects: [
            { entityApiName: 'Network', joinType: 'root' },
            { entityApiName: 'NetworkMember-User', joinType: 'inner', foreignKeyField: 'Network' },
          ],
        },
        categories: [
          {
            columns: {
              'Network.Site.Name': {
                entityColumnName: 'Site.Name',
                fullyQualifiedName: 'Network.Site.Name',
                lookupParentEntity: 'Site',
                isLookup: true,
                isCustom: false,
                dataType: 'string',
              },
            },
          },
        ],
      },
    },
    schemas: new Map([
      ['Network', { name: 'Network', fields: [{ name: 'Id' }] }],
      ['Site', { name: 'Site', fields: [{ name: 'Name', nameField: true }] }],
    ]),
  };
}
function provider(value: ReturnType<typeof fixture>): SfTargetReferenceProvider {
  return new SfTargetReferenceProvider({
    now: () => now,
    connect: async () => ({
      identity: async () => ({ orgId: 'org', principal: 'user' }),
      tabs: async () => [],
      matchingRules: async () => ({ records: [], done: true }),
      reportDescribe: async () => value.report,
      describe: async (name) => {
        const schema = value.schemas.get(name);
        if (!schema) throw new Error('Unavailable describe');
        return schema;
      },
    }),
  });
}
describe('Analytics-only root lookup columns', () => {
  it('keeps an exact root scalar column resolvable when child tables are joined', async () => {
    const value = fixture();
    value.report.reportTypeMetadata.categories[0].columns['Network.LogoutUrl'] = {
      entityColumnName: 'Network.LogoutUrl',
      fullyQualifiedName: 'Network.LogoutUrl',
      isCustom: false,
      isLookup: false,
      dataType: 'url',
    };
    const result = await provider(value).resolve(['ReportTypeColumn:NetworkLogins:Network:LogoutUrl'], 'org', '67.0');
    expect(result.observations[0].status).to.equal('target-present');
    expect(result.observations[0].boundReferences).to.include('CustomField:Network.LogoutUrl');
  });
  it('accepts a root lookup in a multi-table report without asserting generic field availability', async () => {
    const result = await provider(fixture()).resolve(
      [reference, 'CustomField:Network.Site', 'CustomField:Network.SiteId'],
      'org',
      '67.0'
    );
    const observation = result.observations.find((item) => item.reference === reference)!;
    expect(observation.status).to.equal('target-present');
    expect(observation.boundReferences).to.include.members([
      'CustomObject:Network',
      'CustomField:Network.Site',
      'CustomField:Network.SiteId',
      'CustomObject:Site',
      'CustomField:Site.Name',
    ]);
    expect(
      result.observations
        .filter((item) => item.reference !== reference)
        .every((item) => item.status === 'target-unknown')
    ).to.equal(true);
  });
  for (const local of ['CustomField:Network.Site', 'CustomField:Network.SiteId', 'CustomField:Site.Name']) {
    it(`preserves an excluded local prerequisite ${local}`, async () => {
      mock.timers.enable({ now: Date.parse(now), apis: ['Date'] });
      try {
        const builder = new DependencyGraphBuilder();
        builder.addComponent({
          type: 'ReportType',
          name: 'NetworkLogins',
          filePath: '',
          dependencies: new Set([reference]),
          dependents: new Set(),
          priorityBoost: 0,
        });
        const analysis = builder.build();
        analysis.scopeExcludedLocalReferences = [local];
        const result = await resolveAnalysisReferences(analysis, {
          targetOrg: 'org',
          apiVersion: '67.0',
          provider: provider(fixture()),
        });
        expect([...result.executionGraph!.get('ReportType:NetworkLogins')!]).to.deep.equal([reference]);
      } finally {
        mock.timers.reset();
      }
    });
  }
  const invalid: Array<[string, (value: ReturnType<typeof fixture>) => void]> = [
    [
      'different report',
      (v) => {
        Object.assign(v.report.attributes!, { reportType: 'Other__c' });
      },
    ],
    [
      'different root',
      (v) => {
        Object.assign(v.report.reportTypeMetadata.objects[0], { apiName: 'Other' });
      },
    ],
    [
      'nonroot table',
      (v) => {
        Object.assign(v.report.reportTypeMetadata.apiCustomReportTypeDetail.objects[0], { joinType: 'inner' });
      },
    ],
    [
      'unproven lookup',
      (v) => {
        Object.assign(v.report.reportTypeMetadata.categories[0].columns['Network.Site.Name'], { isLookup: false });
      },
    ],
    [
      'custom lookup',
      (v) => {
        Object.assign(v.report.reportTypeMetadata.categories[0].columns['Network.Site.Name'], { isCustom: true });
      },
    ],
    [
      'wrong target identity',
      (v) => {
        Object.assign(v.report.reportTypeMetadata.categories[0].columns['Network.Site.Name'], {
          lookupParentEntity: 'Group',
        });
      },
    ],
    [
      'missing target describe',
      (v) => {
        v.schemas.delete('Site');
      },
    ],
    [
      'conflicting observed key',
      (v) => {
        v.schemas.get('Network')!.fields.push({ name: 'SiteId', referenceTo: ['Group'] });
      },
    ],
  ];
  for (const [label, mutate] of invalid)
    it(`rejects ${label}`, async () => {
      const value = fixture();
      mutate(value);
      expect((await provider(value).resolve([reference], 'org', '67.0')).observations[0].status).to.equal(
        'target-unknown'
      );
    });
});
