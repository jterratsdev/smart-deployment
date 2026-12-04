import { expect } from 'chai';
import { describe, it } from 'mocha';
import { SfTargetReferenceProvider } from '../../../src/deployment/sf-target-reference-provider.js';
import type { TargetReportDescription } from '../../../src/deployment/target-report-projection.js';
import type { TargetObjectDescription } from '../../../src/deployment/target-object-schema.js';
import { buildExecutionProjection } from '../../../src/dependencies/reference-resolution.js';

type Fault =
  | 'none'
  | 'missing-member'
  | 'duplicate-child'
  | 'missing-link'
  | 'duplicate-link'
  | 'wrong-report'
  | 'wrong-key'
  | 'wrong-owner'
  | 'wrong-projection';
const path = 'Network.NetworkMembers.LoginHistory';
const relationship = `ReportTypeRelationship:Logins:${path}`;
const column = `ReportTypeColumn:Logins:${path}:LoginTime`;
const now = '2026-12-04T12:00:00.000Z';

function provider(fault: Fault = 'none'): SfTargetReferenceProvider {
  const schemas = new Map<string, TargetObjectDescription>([
    [
      'Network',
      {
        name: 'Network',
        fields: [{ name: 'Id' }],
        childRelationships: [{ relationshipName: 'NetworkMembers', childSObject: 'NetworkMember', field: 'NetworkId' }],
      },
    ],
    [
      'NetworkMember',
      {
        name: 'NetworkMember',
        fields: [
          { name: 'Id' },
          { name: 'NetworkId', relationshipName: 'Network', referenceTo: ['Network'] },
          { name: 'CreatedById', referenceTo: ['User'] },
          ...(fault === 'missing-member' ? [] : [{ name: 'MemberId', referenceTo: ['User'] }]),
        ],
      },
    ],
    [
      'User',
      {
        name: 'User',
        fields: [{ name: 'Id' }],
        childRelationships: [
          { relationshipName: null, childSObject: 'LoginHistory', field: 'UserId' },
          ...(fault === 'duplicate-child'
            ? [{ relationshipName: null, childSObject: 'LoginHistory', field: 'UserId' }]
            : []),
        ],
      },
    ],
    [
      'LoginHistory',
      {
        name: 'LoginHistory',
        fields: [
          { name: 'Id' },
          { name: 'LoginTime' },
          ...(fault === 'missing-link' ? [] : [{ name: 'UserId', referenceTo: ['User'] }]),
          ...(fault === 'duplicate-link' ? [{ name: 'UserId', referenceTo: ['User'] }] : []),
        ],
      },
    ],
  ]);
  const report: TargetReportDescription = {
    reportTypeMetadata: {
      objects: [
        { apiName: 'Network' },
        { apiName: 'NetworkMember' },
        { apiName: fault === 'wrong-owner' ? 'Other' : 'LoginHistory' },
      ],
      apiCustomReportTypeDetail: {
        apiName: fault === 'wrong-report' ? 'OtherReport' : 'Logins',
        objects: [
          { entityApiName: 'Network' },
          {
            entityApiName: fault === 'wrong-projection' ? 'Other-User' : 'NetworkMember-User',
            foreignKeyField: 'Network',
          },
          { entityApiName: 'LoginHistory', foreignKeyField: fault === 'wrong-key' ? 'CreatedBy' : 'User' },
        ],
      },
      categories: [
        {
          columns: {
            'NetworkMember_User.Id': { entityColumnName: 'User.Id', fullyQualifiedName: 'NetworkMember_User.Id' },
          },
        },
      ],
    },
  };
  return new SfTargetReferenceProvider({
    now: () => now,
    connect: async () => ({
      identity: async () => ({ orgId: '00D123', principal: '005123' }),
      tabs: async () => [],
      matchingRules: async () => ({ records: [], done: true }),
      describe: async (name) => schemas.get(name)!,
      reportDescribe: async () => report,
    }),
  });
}

describe('Report joins through projected members', () => {
  it('binds the projected User and unnamed LoginHistory join, retaining each local link', async () => {
    const result = await provider().resolve([relationship, column], 'org', '67.0');
    expect(result.observations.map((o) => o.status)).to.deep.equal(['target-present', 'target-present']);
    const links = [
      'CustomObject:Network',
      'CustomObject:NetworkMember',
      'CustomField:NetworkMember.NetworkId',
      'CustomField:NetworkMember.MemberId',
      'CustomObject:User',
      'CustomObject:LoginHistory',
      'CustomField:LoginHistory.UserId',
    ];
    expect(result.observations.find((o) => o.reference === relationship)!.boundReferences).to.include.members(links);
    expect(result.observations.find((o) => o.reference === column)!.boundReferences).to.include.members([
      ...links,
      'CustomField:LoginHistory.LoginTime',
    ]);
    const graph = new Map([
      ['ReportType:Logins', new Set([relationship, column])],
      ...links.map((link): [string, Set<string>] => [link, new Set()]),
    ]);
    const projection = buildExecutionProjection(graph, result, { target: result.target!, now });
    expect([...projection.graph.get('ReportType:Logins')!]).to.have.members(links);
    expect([...graph.get('ReportType:Logins')!]).to.deep.equal([relationship, column]);
  });

  for (const fault of [
    'missing-member',
    'duplicate-child',
    'missing-link',
    'duplicate-link',
    'wrong-report',
    'wrong-key',
    'wrong-owner',
    'wrong-projection',
  ] as const) {
    it(`does not resolve a projected path with ${fault}`, async () => {
      const result = await provider(fault).resolve([relationship, column], 'org', '67.0');
      expect(result.observations.every((o) => o.status !== 'target-present')).to.equal(true);
    });
  }

  it('keeps missing columns and legacy paths without report identity unresolved', async () => {
    const result = await provider().resolve(
      [`ReportTypeColumn:Logins:${path}:RemoteIdentifier`, `ReportTypeRelationship:${path}`],
      'org',
      '67.0'
    );
    expect(result.observations.map((o) => o.status)).to.deep.equal(['target-unknown', 'target-unknown']);
  });
});
