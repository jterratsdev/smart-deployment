import { expect } from 'chai';
import { describe, it } from 'mocha';
import {
  SfTargetReferenceProvider,
  type TargetReferenceConnection,
} from '../../../src/deployment/sf-target-reference-provider.js';

const now = '2026-11-04T12:00:00.000Z';
function connection(overrides: Partial<TargetReferenceConnection> = {}): TargetReferenceConnection {
  return {
    identity: async () => ({ orgId: '00D123', principal: '005123' }),
    describe: async (name) => ({ name, fields: [{ name: 'Name' }, { name: 'CreatedById' }] }),
    tabs: async () => [{ name: 'standard-Account' }],
    matchingRules: async () => ({
      records: [{ DeveloperName: 'Standard', SobjectType: 'Account', RuleStatus: 'Active' }],
      done: true,
    }),
    ...overrides,
  };
}
function provider(overrides: Partial<TargetReferenceConnection> = {}): SfTargetReferenceProvider {
  return new SfTargetReferenceProvider({ connect: async () => connection(overrides), now: () => now });
}

describe('Salesforce target reference provider', () => {
  it('binds standard translation tokens only to a unique field on the exact target owner', async () => {
    const resolver = new SfTargetReferenceProvider({
      now: () => now,
      connect: async (orgId) =>
        connection({
          identity: async () => ({ orgId, principal: 'user' }),
          describe: async (name) => ({
            name: name === 'Wrong' ? 'Account' : name,
            fields:
              orgId === 'other'
                ? []
                : [
                    { name: 'Rating', custom: false },
                    { name: 'Priority', custom: false },
                    { name: 'Private__c', custom: true },
                    { name: 'Code', custom: false },
                    { name: 'CODE', custom: false },
                  ],
          }),
        }),
    });
    const references = [
      'Account:rating_account',
      'Case:priority_case',
      'Case:Priority',
      'Case:rating_account',
      'Case:private__c_case',
      'Case:code_case',
      'Wrong:Rating',
      'Case:Priority.Id',
    ].map((token) => 'TranslationField:' + token);
    const [first, second] = await Promise.all(
      ['first', 'other'].map(async (org) => resolver.resolve(references, org, '67.0'))
    );
    const results = new Map(first.observations.map((item) => [item.reference, item]));
    expect(references.map((key) => results.get(key)?.status)).to.deep.equal([
      'target-present',
      'target-present',
      'target-present',
      'target-unknown',
      'target-unknown',
      'ambiguous',
      'target-unknown',
      'target-unknown',
    ]);
    expect(results.get(references[0])?.boundReferences).to.deep.equal([
      'CustomObject:Account',
      'CustomField:Account.Rating',
    ]);
    expect(results.get(references[1])?.boundReferences).to.deep.equal([
      'CustomObject:Case',
      'CustomField:Case.Priority',
    ]);
    expect(second.observations.every((item) => item.status === 'target-unknown')).to.equal(true);
  });

  it('proves nested child joins and retains their concrete schema prerequisites', async () => {
    const calls: string[] = [];
    const resolver = provider({
      reportDescribe: async () => ({
        reportTypeMetadata: {
          objects: [{ apiName: 'Account' }, { apiName: 'Contact' }, { apiName: 'Case' }],
          apiCustomReportTypeDetail: {
            apiName: 'Accounts',
            objects: [
              { entityApiName: 'Account' },
              { entityApiName: 'Contact', foreignKeyField: 'AccountId' },
              { entityApiName: 'Case', foreignKeyField: 'ContactId' },
            ],
          },
          categories: [],
        },
      }),
      describe: async (name) => {
        calls.push(name);
        if (name === 'Account')
          return {
            name,
            fields: [{ name: 'Name' }],
            childRelationships: [{ relationshipName: 'Contacts', childSObject: 'Contact', field: 'AccountId' }],
          };
        if (name === 'Contact')
          return {
            name,
            fields: [{ name: 'AccountId', referenceTo: ['Account'] }, { name: 'LastName' }],
            childRelationships: [{ relationshipName: 'Cases', childSObject: 'Case', field: 'ContactId' }],
          };
        return { name, fields: [{ name: 'ContactId', referenceTo: ['Contact'] }, { name: 'Subject' }] };
      },
    });
    const result = await resolver.resolve(
      [
        'ReportTypeRelationship:Account.Contacts.Cases',
        'ReportTypeColumn:Accounts:Account.Contacts:LastName',
        'ReportTypeColumn:Accounts:Account.Contacts.Cases:Subject',
      ],
      'alias',
      '67.0'
    );
    expect(result.observations.every((observation) => observation.status === 'target-present')).to.equal(true);
    expect(calls).to.have.members(['Account', 'Contact', 'Case']);
    expect(
      result.observations.find((observation) => observation.reference.endsWith(':Subject'))!.boundReferences
    ).to.have.members([
      'CustomObject:Account',
      'CustomObject:Contact',
      'CustomField:Contact.AccountId',
      'CustomObject:Case',
      'CustomField:Case.ContactId',
      'CustomField:Case.Subject',
    ]);
  });

  it('does not prove joins with duplicate, custom or inconsistent relationship evidence', async () => {
    await Promise.all(
      (['duplicate', 'custom', 'wrong-parent', 'wrong-child', 'unavailable'] as const).map(async (mode) => {
        const result = await provider({
          describe: async (name) => {
            if (name === 'Account') {
              const relation = {
                relationshipName: 'Contacts',
                childSObject: 'Contact',
                field: mode === 'custom' ? 'Account__c' : 'AccountId',
              };
              return { name, fields: [], childRelationships: mode === 'duplicate' ? [relation, relation] : [relation] };
            }
            if (mode === 'unavailable') throw new Error('describe failed');
            return {
              name: mode === 'wrong-child' ? 'Other' : name,
              fields: [{ name: 'AccountId', referenceTo: [mode === 'wrong-parent' ? 'Other' : 'Account'] }],
            };
          },
        }).resolve(['ReportTypeRelationship:Account.Contacts'], 'alias', '67.0');
        expect(result.observations[0].status, mode).to.equal(mode === 'duplicate' ? 'ambiguous' : 'target-unknown');
      })
    );
  });
  it('binds direct report columns through exact standard-field identities and relationship names', async () => {
    let calls = 0;
    const result = await provider({
      describe: async (name) => {
        calls++;
        return { name, fields: [{ name: 'Name' }, { name: 'OwnerId', relationshipName: 'Owner' }] };
      },
    }).resolve(
      ['ReportTypeColumn:Accounts:Account:Owner', 'ReportTypeColumn:Accounts:Account:Name', 'CustomObject:Account'],
      'alias',
      '67.0'
    );
    expect(result.observations.every((item) => item.status === 'target-present')).to.equal(true);
    expect(calls).to.equal(1);
    expect(result.observations.find((item) => item.reference.endsWith(':Owner'))!.evidence).to.include({
      source: '/services/data/v67.0/sobjects/Account/describe',
      orgId: '00D123',
      principal: '005123',
    });
  });

  it('keeps generic field identities strict and report schema evidence scoped to each target', async () => {
    let calls = 0;
    const resolver = provider({
      describe: async (name) => {
        calls++;
        if (calls > 1) throw new Error('schema unavailable');
        return { name, fields: [{ name: 'OwnerId', relationshipName: 'Owner' }] };
      },
    });
    const references = ['ReportTypeColumn:Accounts:Account:Owner', 'CustomField:Account.Owner'];
    const first = await resolver.resolve(references, 'one', '67.0');
    expect(first.observations.find((item) => item.reference.startsWith('CustomField:'))!.status).to.equal(
      'target-unknown'
    );
    expect(first.observations.find((item) => item.reference.startsWith('ReportTypeColumn:'))!.status).to.equal(
      'target-present'
    );
    const second = await resolver.resolve(references, 'two', '67.0');
    expect(second.observations.every((item) => item.status === 'target-unknown')).to.equal(true);
    expect(calls).to.equal(2);
  });

  it('does not resolve ambiguous, custom, joined or unavailable report columns', async () => {
    const result = await provider({
      describe: async (name) => ({
        name,
        fields: [
          { name: 'Owner' },
          { name: 'OwnerId', relationshipName: 'Owner' },
          { name: 'Lookup__c', relationshipName: 'Lookup__r' },
        ],
      }),
    }).resolve(
      [
        'ReportTypeColumn:Accounts:Account:Owner',
        'ReportTypeColumn:Accounts:Account:Lookup__r',
        'ReportTypeColumn:Accounts:Account:Missing',
        'ReportTypeColumn:Accounts:Account.Contacts:Name',
        'ReportTypeColumn:Accounts:Account:Owner.Name',
      ],
      'alias',
      '67.0'
    );
    expect(result.observations.find((item) => item.reference.endsWith(':Owner'))!.status).to.equal('ambiguous');
    expect(result.observations.filter((item) => item.status === 'target-unknown')).to.have.length(4);
  });
  it('does not assume standard actions exist without positive inventory evidence', async () => {
    const result = await provider().resolve(['QuickAction:FeedItem.TextPost'], 'alias', '67.0');
    expect(result.observations[0].status).to.equal('target-unknown');
  });
  it('resolves exact global and object actions with per-call inventory reuse', async () => {
    const calls: Array<string | undefined> = [];
    const resolver = provider({
      quickActions: async (owner) => {
        calls.push(owner);
        return owner === 'EmailMessage'
          ? [{ name: 'EmailMessage._Reply' }, { name: 'EmailMessage._Forward' }]
          : owner
          ? []
          : [{ name: 'FeedItem.TextPost' }];
      },
    });
    const result = await resolver.resolve(
      [
        'QuickAction:FeedItem.TextPost',
        'QuickAction:EmailMessage._Reply',
        'QuickAction:EmailMessage._Forward',
        'QuickAction:Case.Missing',
        'QuickAction:TextPost',
      ],
      'alias',
      '67.0'
    );
    expect(result.observations.filter((o) => o.status === 'target-present').map((o) => o.reference)).to.have.members([
      'QuickAction:FeedItem.TextPost',
      'QuickAction:EmailMessage._Reply',
      'QuickAction:EmailMessage._Forward',
    ]);
    expect(calls).to.have.members([undefined, 'EmailMessage', 'Case']);
    expect(result.observations.find((o) => o.reference === 'QuickAction:EmailMessage._Reply')!.evidence).to.include({
      source: '/services/data/v67.0/sobjects/EmailMessage/quickActions',
      orgId: '00D123',
      principal: '005123',
      completeness: 'positive-only',
    });
  });

  it('preserves unknown actions on failure, rejects unsafe names, and does not cache across targets', async () => {
    let calls = 0;
    const resolver = provider({
      quickActions: async () => {
        calls++;
        if (calls === 1) return [{ name: 'SendEmail' }];
        throw new Error('unavailable');
      },
    });
    expect((await resolver.resolve(['QuickAction:SendEmail'], 'one', '67.0')).observations[0].status).to.equal(
      'target-present'
    );
    expect((await resolver.resolve(['QuickAction:SendEmail'], 'two', '67.0')).observations[0].status).to.equal(
      'target-unknown'
    );
    expect((await resolver.resolve(['QuickAction:../unsafe'], 'two', '67.0')).observations[0].status).to.equal(
      'target-unknown'
    );
    expect(calls).to.equal(2);
  });

  it('keeps duplicate action identities ambiguous', async () => {
    const result = await provider({ quickActions: async () => [{ name: 'SendEmail' }, { name: 'SendEmail' }] }).resolve(
      ['QuickAction:SendEmail'],
      'alias',
      '67.0'
    );
    expect(result.observations[0].status).to.equal('ambiguous');
  });
  it('keeps duplicate tab definitions ambiguous and skips tab lookup for unrelated references', async () => {
    let calls = 0;
    const resolver = provider({
      tabs: async () => [],
      tabDefinitions: async () => {
        calls++;
        return { records: [{ Name: 'standard-Task' }, { Name: 'standard-Task' }], done: true };
      },
    });
    expect((await resolver.resolve(['CustomTab:standard-Task'], 'alias', '67.0')).observations[0].status).to.equal(
      'ambiguous'
    );
    await resolver.resolve(['CustomObject:Account'], 'alias', '67.0');
    expect(calls).to.equal(1);
  });
  it('uses exact Tooling tab definitions when the user tab list omits them', async () => {
    let queries = 0;
    const result = await provider({
      tabs: async () => [],
      tabDefinitions: async () => {
        queries++;
        return { records: [{ Name: 'standard-Task' }, { Name: 'standard-Event' }], done: false };
      },
    }).resolve(
      ['CustomTab:standard-Task', 'CustomTab:standard-Event', 'CustomTab:Task', 'CustomTab:standard-Missing'],
      'alias',
      '67.0'
    );
    expect(queries).to.equal(1);
    expect(
      result.observations.filter((item) => item.status === 'target-present').map((item) => item.reference)
    ).to.have.members(['CustomTab:standard-Task', 'CustomTab:standard-Event']);
    expect(result.observations.find((item) => item.reference === 'CustomTab:standard-Task')!.evidence).to.include({
      orgId: '00D123',
      principal: '005123',
      apiVersion: '67.0',
      source: 'ToolingAPI:TabDefinition',
      completeness: 'positive-only',
      observedAt: now,
    });
    expect(result.observations.find((item) => item.reference === 'CustomTab:standard-Missing')!.status).to.equal(
      'target-unknown'
    );
  });

  it('keeps missing tab definitions unknown and does not cache them between targets', async () => {
    let count = 0;
    const resolver = provider({
      tabs: async () => [],
      tabDefinitions: async () => {
        count++;
        if (count === 1) return { records: [{ Name: 'standard-Task' }], done: true };
        throw new Error('unavailable');
      },
    });
    expect((await resolver.resolve(['CustomTab:standard-Task'], 'one', '67.0')).observations[0].status).to.equal(
      'target-present'
    );
    expect((await resolver.resolve(['CustomTab:standard-Task'], 'two', '67.0')).observations[0].status).to.equal(
      'target-unknown'
    );
  });
  it('keeps reference API coverage separate from advisory component versions', async () => {
    let connections = 0;
    const resolver = new SfTargetReferenceProvider({
      connect: async () => {
        connections++;
        return connection();
      },
      now: () => now,
    });
    const unsupported = await resolver.resolve(['CustomObject:Account'], 'alias', '60.0');
    expect(unsupported.observations[0].status).to.equal('target-unknown');
    expect(connections).to.equal(0);
    const supported = await resolver.resolve(['CustomObject:Account'], 'alias', '61.0');
    expect(supported.observations[0].status).to.equal('target-present');
    expect(connections).to.equal(1);
  });
  it('does not connect to a default org when the explicit target is empty', async () => {
    let connected = false;
    const resolver = new SfTargetReferenceProvider({
      connect: async () => {
        connected = true;
        return connection();
      },
    });
    expect((await resolver.resolve(['CustomObject:Account'], '', '68.0')).observations[0].status).to.equal(
      'target-unknown'
    );
    expect(connected).to.equal(false);
  });

  it('does not accept a schema response for a different object', async () => {
    const result = await provider({ describe: async () => ({ name: 'Contact', fields: [{ name: 'Name' }] }) }).resolve(
      ['CustomObject:Account', 'CustomField:Account.Name'],
      'alias',
      '68.0'
    );
    expect(result.observations.every((item) => item.status === 'target-unknown')).to.equal(true);
  });
  it('records exact identity and target evidence with one describe per object', async () => {
    let describes = 0;
    const result = await provider({
      describe: async (name) => {
        describes++;
        return { name, fields: [{ name: 'Name' }] };
      },
    }).resolve(['CustomObject:Account', 'CustomField:Account.Name', 'CustomField:Account.Name'], 'alias', '68.0');
    expect(describes).to.equal(1);
    expect(result.target).to.deep.equal({ orgId: '00D123', principal: '005123', apiVersion: '68.0' });
    expect(result.observations).to.have.length(2);
    for (const observation of result.observations) {
      expect(observation.status).to.equal('target-present');
      expect(observation.evidence).to.include({
        orgId: '00D123',
        principal: '005123',
        apiVersion: '68.0',
        observedAt: now,
        completeness: 'positive-only',
      });
    }
  });

  it('does not persist describe caches between resolves', async () => {
    let count = 0;
    const resolver = provider({
      describe: async (name) => {
        count++;
        return { name, fields: count === 1 ? [{ name: 'Name' }] : [] };
      },
    });
    expect((await resolver.resolve(['CustomField:Account.Name'], 'first', '68.0')).observations[0].status).to.equal(
      'target-present'
    );
    expect((await resolver.resolve(['CustomField:Account.Name'], 'second', '68.0')).observations[0].status).to.equal(
      'target-unknown'
    );
    expect(count).to.equal(2);
  });

  it('keeps unavailable, absent and unsupported symbols unknown without leaking failures', async () => {
    const result = await provider({
      describe: async () => {
        throw new Error('secret token and local path');
      },
    }).resolve(['CustomField:Account.Name', 'ApexClass:Unknown', 'CustomTab:standard-Unknown'], 'alias', '68.0');
    expect(result.observations.every((item) => item.status === 'target-unknown')).to.equal(true);
    expect(JSON.stringify(result)).not.to.include('secret');
  });

  it('keeps known platform symbols independent of unavailable authentication', async () => {
    const result = await provider({
      identity: async () => {
        throw new Error('secret');
      },
    }).resolve(['CustomObject:Account', 'force:hasRecordId'], 'alias', '68.0');
    expect(result.target).to.equal(undefined);
    expect(result.observations.find((item) => item.reference === 'CustomObject:Account')!.status).to.equal(
      'target-unknown'
    );
    expect(result.observations.find((item) => item.reference === 'force:hasRecordId')!.status).to.equal(
      'platform-contract'
    );
  });

  it('matches standard tab names exactly and never assumes all standard tabs exist', async () => {
    let requests = 0;
    const result = await provider({
      tabs: async () => {
        requests++;
        return [{ name: 'standard-Account' }];
      },
    }).resolve(['CustomTab:standard-Account', 'CustomTab:Account', 'CustomTab:standard-Missing'], 'alias', '68.0');
    expect(requests).to.equal(1);
    expect(
      result.observations.filter((item) => item.status === 'target-present').map((item) => item.reference)
    ).to.deep.equal(['CustomTab:standard-Account']);
    expect(result.observations.filter((item) => item.status === 'target-missing')).to.be.empty;
  });

  it('records matching-rule existence and activation separately, without repeated queries', async () => {
    let requests = 0;
    const result = await provider({
      matchingRules: async () => {
        requests++;
        return {
          done: true,
          records: [
            { DeveloperName: 'Standard', SobjectType: 'Account', RuleStatus: 'Active' },
            { DeveloperName: 'Draft', SobjectType: 'Account', RuleStatus: 'Inactive' },
          ],
        };
      },
    }).resolve(
      ['MatchingRule:Account.Standard', 'MatchingRule:Account.Draft', 'MatchingRule:Account.Missing'],
      'alias',
      '68.0'
    );
    expect(requests).to.equal(1);
    expect(result.observations.find((item) => item.reference.endsWith('.Standard'))).to.include({
      status: 'target-present',
      readiness: 'active',
    });
    expect(result.observations.find((item) => item.reference.endsWith('.Draft'))).to.include({
      status: 'target-present',
      readiness: 'inactive',
    });
    expect(result.observations.find((item) => item.reference.endsWith('.Missing'))!.status).to.equal('target-unknown');
  });

  it('does not interpret incomplete rule queries as absence or choose duplicate identities', async () => {
    const rule = { DeveloperName: 'Standard', SobjectType: 'Account', RuleStatus: 'Active' };
    const result = await provider({ matchingRules: async () => ({ done: false, records: [rule, rule] }) }).resolve(
      ['MatchingRule:Account.Standard', 'MatchingRule:Account.Missing'],
      'alias',
      '68.0'
    );
    expect(result.observations.find((item) => item.reference.endsWith('.Standard'))!.status).to.equal('ambiguous');
    expect(result.observations.find((item) => item.reference.endsWith('.Missing'))!.status).to.equal('target-unknown');
  });

  it('validates API versions and object names before requesting unsafe paths', async () => {
    let connects = 0;
    const resolver = new SfTargetReferenceProvider({
      connect: async () => {
        connects++;
        return connection();
      },
    });
    const result = await resolver.resolve(['CustomObject:Account'], 'alias', '../bad');
    expect(connects).to.equal(0);
    expect(result.observations[0].status).to.equal('target-unknown');
    let describes = 0;
    await provider({
      describe: async (name) => {
        describes++;
        return { name, fields: [] };
      },
    }).resolve(['CustomObject:Account/describe', 'CustomField:Account/describe.Name'], 'alias', '68.0');
    expect(describes).to.equal(0);
  });
});
