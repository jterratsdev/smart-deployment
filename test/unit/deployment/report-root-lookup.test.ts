import { expect } from 'chai';
import { describe, it } from 'mocha';
import { SfTargetReferenceProvider } from '../../../src/deployment/sf-target-reference-provider.js';
import type { TargetObjectDescription } from '../../../src/deployment/target-object-schema.js';
import type { TargetReportDescription } from '../../../src/deployment/target-report-projection.js';
import { buildExecutionProjection } from '../../../src/dependencies/reference-resolution.js';

const reference = 'ReportTypeColumn:UserDetails:User:CallCenter';
const now = '2026-12-10T00:00:00.000Z';
function fixture(): { report: TargetReportDescription; schemas: Map<string, TargetObjectDescription> } {
  return {
    schemas: new Map([
      [
        'User',
        { name: 'User', fields: [{ name: 'CallCenterId', relationshipName: null, referenceTo: ['CallCenter'] }] },
      ],
      ['CallCenter', { name: 'CallCenter', fields: [{ name: 'Name', nameField: true }] }],
    ]),
    report: {
      attributes: { reportType: 'UserDetails__c' },
      reportMetadata: { reportType: { type: 'UserDetails__c' } },
      reportTypeMetadata: {
        objects: [{ apiName: 'User' }],
        apiCustomReportTypeDetail: { apiName: 'UserDetails', objects: [{ entityApiName: 'User', joinType: 'root' }] },
        categories: [
          {
            columns: {
              'User.CallCenter.Name': {
                entityColumnName: 'CallCenter.Name',
                fullyQualifiedName: 'User.CallCenter.Name',
                isCustom: false,
                isLookup: false,
                dataType: 'string',
                lookupParentEntity: 'CallCenter',
              },
            },
          },
        ],
      },
    },
  };
}
async function resolve(
  value: ReturnType<typeof fixture>
): Promise<Awaited<ReturnType<SfTargetReferenceProvider['resolve']>>> {
  const provider = new SfTargetReferenceProvider({
    now: () => now,
    connect: async () => ({
      identity: async () => ({ orgId: 'org', principal: 'user' }),
      tabs: async () => [],
      matchingRules: async () => ({ records: [], done: true }),
      describe: async (name) => {
        const schema = value.schemas.get(name);
        if (!schema) throw new Error('Schema unavailable');
        return schema;
      },
      reportDescribe: async () => value.report,
    }),
  });
  return provider.resolve([reference, 'CustomField:User.CallCenter'], 'org', '67.0');
}
describe('Report root lookup display columns', () => {
  it('binds an unnamed standard lookup to its observed name field without resolving a generic alias', async () => {
    const result = await resolve(fixture());
    const observation = result.observations.find((item) => item.reference === reference)!;
    expect(observation.status).to.equal('target-present');
    expect(observation.boundReferences).to.include.members([
      'CustomObject:User',
      'CustomField:User.CallCenterId',
      'CustomObject:CallCenter',
      'CustomField:CallCenter.Name',
    ]);
    expect(result.observations.find((item) => item.reference === 'CustomField:User.CallCenter')!.status).to.equal(
      'target-unknown'
    );
    const graph = new Map([
      ['ReportType:UserDetails', new Set([reference])],
      ['CustomField:User.CallCenterId', new Set<string>()],
      ['CustomField:CallCenter.Name', new Set<string>()],
    ]);
    const projected = buildExecutionProjection(graph, result, { target: result.target, now }).graph;
    expect([...projected.get('ReportType:UserDetails')!]).to.have.members([
      'CustomField:User.CallCenterId',
      'CustomField:CallCenter.Name',
    ]);
  });
  const invalid: Array<[string, (value: ReturnType<typeof fixture>) => void]> = [
    [
      'missing target describe',
      (v) => {
        v.schemas.delete('CallCenter');
      },
    ],
    [
      'wrong parent identity',
      (v) => {
        Object.assign(v.report.attributes!, { reportType: 'Other__c' });
      },
    ],
    [
      'wrong column path',
      (v) => {
        Object.assign(v.report.reportTypeMetadata.categories[0].columns['User.CallCenter.Name'], {
          fullyQualifiedName: 'Other.CallCenter.Name',
        });
      },
    ],
    [
      'custom column',
      (v) => {
        Object.assign(v.report.reportTypeMetadata.categories[0].columns['User.CallCenter.Name'], { isCustom: true });
      },
    ],
    [
      'wrong lookup owner',
      (v) => {
        Object.assign(v.report.reportTypeMetadata.categories[0].columns['User.CallCenter.Name'], {
          lookupParentEntity: 'Group',
        });
      },
    ],
    [
      'different name field',
      (v) => {
        Object.assign(v.schemas.get('CallCenter')!.fields[0], { nameField: false });
      },
    ],
    [
      'polymorphic lookup',
      (v) => {
        v.schemas.get('User')!.fields[0].referenceTo!.push('Group');
      },
    ],
    [
      'unobserved lookup field',
      (v) => {
        Object.assign(v.schemas.get('User')!, { fields: [] });
      },
    ],
  ];
  for (const [label, mutate] of invalid)
    it(`keeps ${label} unresolved`, async () => {
      const value = fixture();
      mutate(value);
      expect((await resolve(value)).observations.find((item) => item.reference === reference)!.status).to.equal(
        'target-unknown'
      );
    });
  it('keeps duplicate Analytics columns ambiguous', async () => {
    const value = fixture();
    value.report.reportTypeMetadata.categories.push(value.report.reportTypeMetadata.categories[0]);
    expect((await resolve(value)).observations.find((item) => item.reference === reference)!.status).to.equal(
      'ambiguous'
    );
  });
});
