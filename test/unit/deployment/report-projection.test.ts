import { expect } from 'chai';
import { describe, it } from 'mocha';
import { SfTargetReferenceProvider } from '../../../src/deployment/sf-target-reference-provider.js';
import type { TargetReportDescription } from '../../../src/deployment/target-report-projection.js';
import { buildExecutionProjection } from '../../../src/dependencies/reference-resolution.js';
import type { DependencyGraph } from '../../../src/types/dependency.js';

function report(): TargetReportDescription {
  return {
    reportTypeMetadata: {
      objects: [{ apiName: 'Network' }, { apiName: 'NetworkMember' }],
      apiCustomReportTypeDetail: {
        apiName: 'Members',
        objects: [{ entityApiName: 'Network' }, { entityApiName: 'NetworkMember-User', foreignKeyField: 'Network' }],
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
}

function resolver(reportDescribe?: () => Promise<TargetReportDescription>, ambiguous = false, missingMember = false) {
  return new SfTargetReferenceProvider({
    now: () => '2026-12-03T00:00:00.000Z',
    connect: async () => ({
      identity: async () => ({ orgId: '00D123', principal: '005123' }),
      tabs: async () => [],
      matchingRules: async () => ({ records: [], done: true }),
      reportDescribe,
      describe: async (name) => {
        if (name === 'Network')
          return {
            name,
            fields: [{ name: 'Id' }],
            childRelationships: [
              { relationshipName: 'NetworkMembers', childSObject: 'NetworkMember', field: 'NetworkId' },
            ],
          };
        if (name === 'NetworkMember')
          return {
            name,
            fields: [
              { name: 'Id' },
              { name: 'NetworkId', relationshipName: 'Network', referenceTo: ['Network'] },
              { name: 'CreatedById', relationshipName: 'CreatedBy', referenceTo: ['User'] },
              ...(missingMember ? [] : [{ name: 'MemberId', relationshipName: 'Member', referenceTo: ['User'] }]),
              ...(ambiguous ? [{ name: 'MemberId', referenceTo: ['User'] }] : []),
            ],
          };
        return {
          name,
          fields: [{ name: 'Id' }, { name: 'Name', nameField: true }, { name: 'Username' }, { name: 'DB_Region__c' }],
        };
      },
    }),
  });
}
const reference = 'ReportTypeColumn:Members:Network.NetworkMembers:Id';

describe('Report junction projections', () => {
  function analyticsColumns(): TargetReportDescription {
    const value = report();
    value.attributes = { reportType: 'Members__c' };
    value.reportMetadata = { reportType: { type: 'Members__c' } };
    value.reportTypeMetadata.apiCustomReportTypeDetail.objects[0].joinType = 'root';
    value.reportTypeMetadata.apiCustomReportTypeDetail.objects[1].joinType = 'inner';
    Object.assign(value.reportTypeMetadata.categories[0].columns, {
      'NetworkMember_User.IsSystemControlled': {
        entityColumnName: 'User.IsSystemControlled',
        fullyQualifiedName: 'NetworkMember_User.IsSystemControlled',
        isCustom: false,
        isLookup: false,
        dataType: 'boolean',
      },
      'NetworkMember_User.ReputationPoints': {
        entityColumnName: 'NetworkMember.ReputationPoints',
        fullyQualifiedName: 'NetworkMember_User.ReputationPoints',
        isCustom: false,
        isLookup: false,
        dataType: 'double',
      },
      'NetworkMember_User.Member.Name': {
        entityColumnName: 'User.Name',
        fullyQualifiedName: 'NetworkMember_User.Member.Name',
        isCustom: false,
        isLookup: true,
        dataType: 'string',
        lookupParentEntity: 'User',
      },
    });
    return value;
  }

  for (const [column, native] of [
    ['IsSystemControlled', 'User.IsSystemControlled'],
    ['ReputationPoints', 'NetworkMember.ReputationPoints'],
    ['Member', 'NetworkMember.MemberId'],
  ]) {
    it(`binds ${column} to its declared owner while retaining join prerequisites`, async () => {
      const ref = `ReportTypeColumn:Members:Network.NetworkMembers:${column}`;
      const result = await resolver(async () => analyticsColumns()).resolve(
        [ref, `CustomField:${native}`],
        'org',
        '67.0'
      );
      const observation = result.observations.find((item) => item.reference === ref)!;
      expect(observation.status).to.equal('target-present');
      expect(observation.boundReferences).to.include.members([
        'CustomField:NetworkMember.NetworkId',
        'CustomField:NetworkMember.MemberId',
        `CustomField:${native}`,
      ]);
      const graph: DependencyGraph = new Map([
        ['ReportType:Members', new Set([ref])],
        [`CustomField:${native}`, new Set()],
      ]);
      expect([
        ...buildExecutionProjection(graph, result, {
          target: result.target!,
          now: '2026-12-03T00:00:00.000Z',
        }).graph.get('ReportType:Members')!,
      ]).to.include(`CustomField:${native}`);
      if (column !== 'Member')
        expect(result.observations.find((item) => item.reference === `CustomField:${native}`)!.status).to.equal(
          'target-unknown'
        );
    });
  }

  for (const mode of ['wrong-report', 'wrong-key', 'wrong-owner', 'custom-column', 'duplicate']) {
    it(`rejects Analytics joined columns with ${mode}`, async () => {
      const value = analyticsColumns();
      if (mode === 'wrong-report') value.attributes!.reportType = 'Other__c';
      if (mode === 'wrong-key')
        value.reportTypeMetadata.apiCustomReportTypeDetail.objects[1].foreignKeyField = 'CreatedBy';
      if (mode === 'wrong-owner')
        value.reportTypeMetadata.categories[0].columns['NetworkMember_User.IsSystemControlled'].entityColumnName =
          'Network.IsSystemControlled';
      if (mode === 'custom-column')
        value.reportTypeMetadata.categories[0].columns['NetworkMember_User.IsSystemControlled'].isCustom = true;
      if (mode === 'duplicate')
        value.reportTypeMetadata.categories.push({
          columns: {
            'NetworkMember_User.IsSystemControlled':
              value.reportTypeMetadata.categories[0].columns['NetworkMember_User.IsSystemControlled'],
          },
        });
      const result = await resolver(async () => value).resolve(
        ['ReportTypeColumn:Members:Network.NetworkMembers:IsSystemControlled'],
        'org',
        '67.0'
      );
      expect(result.observations[0].status).to.equal(mode === 'duplicate' ? 'ambiguous' : 'target-unknown');
    });
  }

  it('does not substitute CreatedById when the documented member field is unavailable', async () => {
    const result = await resolver(async () => report(), false, true).resolve([reference], 'org', '67.0');
    expect(result.observations[0].status).to.equal('target-unknown');
  });

  it('keeps unrecognized projection aliases ambiguous when multiple fields target User', async () => {
    const metadata = report();
    metadata.reportTypeMetadata.apiCustomReportTypeDetail.objects[1].entityApiName = 'Other-User';
    metadata.reportTypeMetadata.categories[0].columns = {
      'Other_User.Id': { entityColumnName: 'User.Id', fullyQualifiedName: 'Other_User.Id' },
    };
    const result = await resolver(async () => metadata).resolve([reference], 'org', '67.0');
    expect(result.observations[0].status).to.equal('ambiguous');
  });

  it('retains local custom fields behind joined report columns as execution prerequisites', async () => {
    const alias = 'ReportTypeColumn:Members:Network.NetworkMembers:DB_Region__c';
    const field = 'CustomField:User.DB_Region__c';
    const result = await resolver(async () => report()).resolve([alias], 'org', '67.0');
    expect(result.observations[0].status).to.equal('target-present');
    expect(result.observations[0].boundReferences).to.include(field);
    const graph: DependencyGraph = new Map([
      ['ReportType:Members', new Set([alias])],
      [field, new Set()],
    ]);
    const projection = buildExecutionProjection(graph, result, {
      target: result.target!,
      now: '2026-12-03T00:00:00.000Z',
    });
    expect([...projection.graph.get('ReportType:Members')!]).to.deep.equal([field]);
    expect([...graph.get('ReportType:Members')!]).to.deep.equal([alias]);
  });

  it('does not invent missing custom fields on a bound report table', async () => {
    const result = await resolver(async () => report()).resolve(
      ['ReportTypeColumn:Members:Network.NetworkMembers:Missing__c'],
      'org',
      '67.0'
    );
    expect(result.observations[0].status).to.equal('target-unknown');
  });

  it('resolves Opportunity Id through contact roles instead of using the contact-role Id', async () => {
    const provider = new SfTargetReferenceProvider({
      connect: async () => ({
        identity: async () => ({ orgId: '00D123', principal: '005123' }),
        tabs: async () => [],
        matchingRules: async () => ({ records: [], done: true }),
        reportDescribe: async () => ({
          reportTypeMetadata: {
            objects: [{ apiName: 'Contact' }, { apiName: 'OpportunityContactRole' }],
            apiCustomReportTypeDetail: {
              apiName: 'Opportunities',
              objects: [{ entityApiName: 'Contact' }, { entityApiName: 'OCR-Opportunity', foreignKeyField: 'Contact' }],
            },
            categories: [
              {
                columns: {
                  'OCR_Opportunity.Id': {
                    entityColumnName: 'Opportunity.Id',
                    fullyQualifiedName: 'OCR_Opportunity.Id',
                  },
                },
              },
            ],
          },
        }),
        describe: async (name) => {
          if (name === 'Contact')
            return {
              name,
              fields: [{ name: 'Id' }],
              childRelationships: [
                {
                  relationshipName: 'OpportunityContactRoles',
                  childSObject: 'OpportunityContactRole',
                  field: 'ContactId',
                },
              ],
            };
          if (name === 'OpportunityContactRole')
            return {
              name,
              fields: [
                { name: 'Id' },
                { name: 'ContactId', relationshipName: 'Contact', referenceTo: ['Contact'] },
                { name: 'OpportunityId', relationshipName: 'Opportunity', referenceTo: ['Opportunity'] },
              ],
            };
          return { name, fields: [{ name: 'Id' }] };
        },
      }),
    });
    const result = await provider.resolve(
      ['ReportTypeColumn:Opportunities:Contact.OpportunityContactRoles:Id'],
      'org',
      '67.0'
    );
    expect(result.observations[0].status).to.equal('target-present');
    expect(result.observations[0].boundReferences).to.include.members([
      'CustomField:Opportunity.Id',
      'CustomField:OpportunityContactRole.OpportunityId',
    ]);
    expect(result.observations[0].boundReferences).not.to.include('CustomField:OpportunityContactRole.Id');
  });

  it('binds the exposed User and preserves the junction foreign keys', async () => {
    let calls = 0;
    const provider = resolver(async () => {
      calls++;
      return report();
    });
    const result = await provider.resolve(
      [reference, 'ReportTypeColumn:Members:Network.NetworkMembers:Username'],
      'org',
      '67.0'
    );
    expect(result.observations.every((o) => o.status === 'target-present')).to.equal(true);
    expect(result.observations[0].boundReferences).to.have.members([
      'CustomObject:Network',
      'CustomObject:NetworkMember',
      'CustomField:NetworkMember.NetworkId',
      'CustomField:NetworkMember.MemberId',
      'CustomObject:User',
      'CustomField:User.Id',
    ]);
    expect(calls).to.equal(1);
  });

  it('does not bind a junction column without report metadata', async () => {
    const result = await resolver().resolve([reference], 'org', '67.0');
    expect(result.observations[0].status).to.equal('target-unknown');
  });

  it('rejects different report definitions, incomplete mappings and ambiguous junction links', async () => {
    await Promise.all(
      ['identity', 'chain', 'join', 'missing', 'duplicate', 'bridge'].map(async (mode) => {
        const metadata = report();
        const d = metadata.reportTypeMetadata;
        if (mode === 'identity') d.apiCustomReportTypeDetail.apiName = 'Other';
        if (mode === 'chain') d.objects[1].apiName = 'Other';
        if (mode === 'join') d.apiCustomReportTypeDetail.objects[1].foreignKeyField = 'Member';
        if (mode === 'missing') d.categories = [];
        if (mode === 'duplicate') d.categories.push(d.categories[0]);
        const result = await resolver(async () => metadata, mode === 'bridge').resolve([reference], 'org', '67.0');
        expect(result.observations[0].status, mode).to.equal(
          ['duplicate', 'bridge'].includes(mode) ? 'ambiguous' : 'target-unknown'
        );
      })
    );
  });

  it('does not reuse report metadata across target resolutions', async () => {
    let calls = 0;
    const provider = resolver(async () => {
      if (++calls > 1) throw new Error('unavailable');
      return report();
    });
    expect((await provider.resolve([reference], 'one', '67.0')).observations[0].status).to.equal('target-present');
    expect((await provider.resolve([reference], 'two', '67.0')).observations[0].status).to.equal('target-unknown');
    expect(calls).to.equal(2);
  });
});
