import { expect } from 'chai';
import { describe, it } from 'mocha';
import { bindReportFieldPath } from '../../../src/deployment/target-report-field-path.js';
import {
  createTargetReportSchemaObserver,
  type TargetReportSchemaDescription,
} from '../../../src/deployment/target-report-schema-observer.js';
import type { ReferenceEvidence } from '../../../src/types/reference-resolution.js';
import type { TargetDescribe } from '../../../src/deployment/target-object-schema.js';

const describeObject: TargetDescribe = async (name) => ({
  name,
  fields:
    name === 'Opportunity'
      ? [
          { name: 'Amount' },
          { name: 'AccountId', relationshipName: 'Account', referenceTo: ['Account'] },
          { name: 'RecordTypeId', relationshipName: 'RecordType', referenceTo: ['RecordType'] },
        ]
      : [{ name: 'Name' }, { name: 'Region__c' }],
});
const evidence: ReferenceEvidence = {
  orgId: '00D123',
  principal: '005123',
  apiVersion: '67.0',
  resolver: 'test',
  source: 'test',
  observedAt: '2026-12-03T00:00:00.000Z',
  completeness: 'positive-only',
};

describe('Analytics report field paths', () => {
  it('retains all Task and Event owner branches for Activity.Owner.Name', async () => {
    await Promise.all(
      ['valid', 'missing-calendar', 'wrong-event-owner', 'duplicate-name'].map(async (mode) => {
        const result = await bindReportFieldPath('Activity.Owner.Name', 'Owner.Name', async (name) => {
          if (name === 'Activity' || (name === 'Calendar' && mode === 'missing-calendar')) return undefined;
          if (name === 'Task' || name === 'Event')
            return {
              name,
              fields: [
                {
                  name: 'OwnerId',
                  relationshipName: 'Owner',
                  referenceTo:
                    name === 'Task' || mode === 'wrong-event-owner' ? ['User', 'Group'] : ['User', 'Calendar'],
                },
              ],
            };
          return {
            name,
            fields: mode === 'duplicate-name' ? [{ name: 'Name' }, { name: 'Name' }] : [{ name: 'Name' }],
          };
        });
        expect(result.status, mode).to.equal(
          mode === 'valid' ? 'target-present' : mode === 'duplicate-name' ? 'ambiguous' : 'target-unknown'
        );
        if (result.status === 'target-present')
          expect(result.boundReferences).to.have.members([
            'CustomObject:Activity',
            'CustomField:Activity.OwnerId',
            'CustomObject:Task',
            'CustomField:Task.OwnerId',
            'CustomObject:Event',
            'CustomField:Event.OwnerId',
            'CustomObject:User',
            'CustomField:User.Name',
            'CustomObject:Group',
            'CustomField:Group.Name',
            'CustomObject:Calendar',
            'CustomField:Calendar.Name',
          ]);
      })
    );
  });

  it('binds Activity scalar columns to their concrete Task and Event fields', async () => {
    const schema: TargetDescribe = async (name) => {
      if (name === 'Task')
        return { name, fields: ['Subject', 'ActivityDate', 'Priority', 'Status'].map((field) => ({ name: field })) };
      if (name === 'Event') return { name, fields: [{ name: 'Subject' }, { name: 'ActivityDate' }] };
      return undefined;
    };
    for (const field of ['Subject', 'ActivityDate']) {
      const result = await bindReportFieldPath(`Activity.${field}`, `Activity.${field}`, schema);
      expect(result.status, field).to.equal('target-present');
      if (result.status === 'target-present')
        expect(result.boundReferences).to.have.members([
          'CustomObject:Activity',
          `CustomField:Activity.${field}`,
          'CustomObject:Task',
          `CustomField:Task.${field}`,
          'CustomObject:Event',
          `CustomField:Event.${field}`,
        ]);
      const missing = await bindReportFieldPath(`Activity.${field}`, `Activity.${field}`, async (name) =>
        name === 'Task' ? { name, fields: [{ name: field }] } : undefined
      );
      expect(missing.status, field).to.equal('target-unknown');
    }
    await Promise.all(
      ['Priority', 'Status'].map(async (field) => {
        const result = await bindReportFieldPath(`Activity.${field}`, `Activity.${field}`, schema);
        expect(result.status).to.equal('target-present');
        if (result.status === 'target-present')
          expect(result.boundReferences).to.have.members([
            'CustomObject:Activity',
            `CustomField:Activity.${field}`,
            'CustomObject:Task',
            `CustomField:Task.${field}`,
          ]);
      })
    );
    const mismatch = await bindReportFieldPath('Activity.Subject', 'Task.Subject', schema);
    expect(mismatch.status).to.equal('target-unknown');
    const custom = await bindReportFieldPath('Activity.Custom__c', 'Activity.Custom__c', schema);
    expect(custom.status).to.equal('target-unknown');
  });

  it('binds an unnamed child relation only with a unique child entity and matching foreign key', async () => {
    await Promise.all(
      ['valid', 'multiple', 'wrong-parent', 'missing-child', 'named', 'wrong-entity'].map(async (mode) => {
        const result = await bindReportFieldPath(
          'User.LoginHistory.LoginTime',
          mode === 'wrong-entity' ? 'User.LoginTime' : 'LoginHistory.LoginTime',
          async (name) => {
            if (name === 'User')
              return {
                name,
                fields: [],
                childRelationships: [
                  {
                    relationshipName: mode === 'named' ? 'History' : null,
                    childSObject: 'LoginHistory',
                    field: 'UserId',
                  },
                  ...(mode === 'multiple'
                    ? [{ relationshipName: null, childSObject: 'LoginHistory', field: 'OtherUserId' }]
                    : []),
                ],
              };
            if (mode === 'missing-child') return undefined;
            return {
              name,
              fields: [
                { name: 'LoginTime' },
                { name: 'UserId', referenceTo: [mode === 'wrong-parent' ? 'Contact' : 'User'] },
              ],
            };
          }
        );
        expect(result.status, mode).to.equal(
          mode === 'valid' ? 'target-present' : mode === 'multiple' ? 'ambiguous' : 'target-unknown'
        );
        if (result.status === 'target-present')
          expect(result.boundReferences).to.have.members([
            'CustomObject:User',
            'CustomObject:LoginHistory',
            'CustomField:LoginHistory.UserId',
            'CustomField:LoginHistory.LoginTime',
          ]);
      })
    );
  });

  it('requires a unique root identity before binding a non-lookup column without a qualified path', async () => {
    await Promise.all(
      ['valid', 'lookup', 'no-root', 'wrong-root', 'duplicate-root', 'wrong-path'].map(async (mode) => {
        const observer = createTargetReportSchemaObserver(
          async (name): Promise<TargetReportSchemaDescription> => ({
            attributes: { reportType: name },
            reportMetadata: { reportType: { type: name } },
            reportTypeMetadata: {
              objectRelationships: mode === 'no-root' ? [] : [{ primaryEntityField: 'ID' }],
              categories: [
                {
                  columns: {
                    ID: {
                      fullyQualifiedName: 'Account.Id',
                      entityColumnName: mode === 'wrong-root' ? 'Contact.Id' : 'Account.Id',
                    },
                    REGION: {
                      entityColumnName: 'Account.Region__c',
                      isLookup: mode === 'lookup',
                      fullyQualifiedName: mode === 'wrong-path' ? 'Invalid.path' : undefined,
                    },
                  },
                },
                ...(mode === 'duplicate-root'
                  ? [{ columns: { ID: { fullyQualifiedName: 'Account.Id', entityColumnName: 'Account.Id' } } }]
                  : []),
              ],
            },
          }),
          describeObject
        );
        const result = await observer('ReportColumn:Accounts:REGION', evidence);
        expect(result.status, mode).to.equal(mode === 'valid' ? 'target-present' : 'target-unknown');
        if (mode === 'valid') expect(result.boundReferences).to.include('CustomField:Account.Region__c');
      })
    );
  });

  it('binds retrieved custom report root columns only with matching root identity and field evidence', async () => {
    await Promise.all(
      ['valid', 'wrong-type', 'wrong-root', 'missing-detail', 'joined', 'duplicate', 'wrong-field'].map(
        async (mode) => {
          const column = { fullyQualifiedName: 'Account.Region__c', entityColumnName: 'Account.Region__c' };
          const observer = createTargetReportSchemaObserver(
            async (name) => ({
              attributes: { reportType: name },
              reportMetadata: { reportType: { type: name } },
              reportTypeMetadata: {
                apiCustomReportTypeDetail:
                  mode === 'missing-detail'
                    ? undefined
                    : {
                        apiName: mode === 'wrong-type' ? 'Other' : 'Accounts',
                        objects: [{ entityApiName: mode === 'wrong-root' ? 'Contact' : 'Account', joinType: 'root' }],
                      },
                categories: [
                  {
                    columns: {
                      'Account.Region__c':
                        mode === 'wrong-field' ? { ...column, entityColumnName: 'Contact.Name' } : column,
                    },
                  },
                  ...(mode === 'duplicate' ? [{ columns: { 'Account.Region__c': column } }] : []),
                ],
              },
            }),
            describeObject
          );
          const key = mode === 'joined' ? 'Account.Contacts$Region__c' : 'Account$Region__c';
          const result = await observer(`ReportColumn:Accounts__c:${encodeURIComponent(key)}`, evidence);
          expect(result.status, mode).to.equal(
            mode === 'valid' ? 'target-present' : mode === 'duplicate' ? 'ambiguous' : 'target-unknown'
          );
          if (mode === 'valid') expect(result.boundReferences).to.include('CustomField:Account.Region__c');
        }
      )
    );
  });

  it('binds Owner.Name to both proven standard owner destinations without choosing one', async () => {
    const result = await bindReportFieldPath('Case.Owner.Name', 'Owner.Name', async (name) => ({
      name,
      fields:
        name === 'Case'
          ? [{ name: 'OwnerId', relationshipName: 'Owner', referenceTo: ['Group', 'User'] }]
          : [{ name: 'Name' }],
    }));
    expect(result.status).to.equal('target-present');
    if (result.status !== 'target-present') throw new Error('Expected owner binding');
    expect(result.boundReferences).to.have.members([
      'CustomObject:Case',
      'CustomField:Case.OwnerId',
      'CustomObject:User',
      'CustomField:User.Name',
      'CustomObject:Group',
      'CustomField:Group.Name',
    ]);
  });

  it('does not prove Owner.Name with an unavailable branch, unexpected target or duplicate field', async () => {
    await Promise.all(
      ['unavailable', 'other-target', 'duplicate', 'custom-link'].map(async (mode) => {
        const result = await bindReportFieldPath('Case.Owner.Name', 'Owner.Name', async (name) => {
          if (name === 'Case')
            return {
              name,
              fields: [
                {
                  name: mode === 'custom-link' ? 'Owner__c' : 'OwnerId',
                  relationshipName: 'Owner',
                  referenceTo: mode === 'other-target' ? ['User', 'Contact'] : ['User', 'Group'],
                },
              ],
            };
          if (mode === 'unavailable' && name === 'Group') return undefined;
          return { name, fields: mode === 'duplicate' ? [{ name: 'Name' }, { name: 'Name' }] : [{ name: 'Name' }] };
        });
        expect(result.status, mode).to.equal(mode === 'duplicate' ? 'ambiguous' : 'target-unknown');
      })
    );
  });

  it('binds compound field aliases only through the observed component and parent definitions', async () => {
    const result = await bindReportFieldPath('Lead.FirstName', 'Lead.Name', async (name) => ({
      name,
      fields: [{ name: 'FirstName', compoundFieldName: 'Name' }, { name: 'Name' }],
    }));
    expect(result.status).to.equal('target-present');
    if (result.status !== 'target-present') throw new Error('Expected compound binding');
    expect(result.boundReferences).to.have.members([
      'CustomObject:Lead',
      'CustomField:Lead.FirstName',
      'CustomField:Lead.Name',
    ]);
    const address = await bindReportFieldPath('Account.BillingCountry', 'Account.BillingAddress', async (name) => ({
      name,
      fields: [{ name: 'BillingCountry', compoundFieldName: 'BillingAddress' }, { name: 'BillingAddress' }],
    }));
    expect(address.status).to.equal('target-present');
  });

  it('does not infer compound membership from a familiar field name or missing/duplicate parents', async () => {
    await Promise.all(
      ['no-membership', 'missing-parent', 'duplicate-parent'].map(async (mode) => {
        const result = await bindReportFieldPath('Lead.FirstName', 'Lead.Name', async (name) => ({
          name,
          fields: [
            { name: 'FirstName', compoundFieldName: mode === 'no-membership' ? undefined : 'Name' },
            ...(mode === 'missing-parent' ? [] : [{ name: 'Name' }]),
            ...(mode === 'duplicate-parent' ? [{ name: 'Name' }] : []),
          ],
        }));
        expect(result.status).to.equal(mode === 'duplicate-parent' ? 'ambiguous' : 'target-unknown');
      })
    );
  });

  it('retains every intermediate field and the exact terminal field', async () => {
    const result = await bindReportFieldPath('Opportunity.Account.Region__c', 'Account.Region__c', describeObject);
    expect(result.status).to.equal('target-present');
    if (result.status !== 'target-present') throw new Error('Expected binding');
    expect(result.boundReferences).to.have.members([
      'CustomObject:Opportunity',
      'CustomField:Opportunity.AccountId',
      'CustomObject:Account',
      'CustomField:Account.Region__c',
    ]);
    expect(
      (await bindReportFieldPath('Opportunity.RecordTypeId', 'Opportunity.RecordType', describeObject)).status
    ).to.equal('target-present');
  });

  it('rejects mismatched terminal entities and unsupported relationship semantics', async () => {
    expect((await bindReportFieldPath('Opportunity.Account.Name', 'User.Name', describeObject)).status).to.equal(
      'target-unknown'
    );
    expect((await bindReportFieldPath('Opportunity.Amount', 'Opportunity.undefined', describeObject)).status).to.equal(
      'target-unknown'
    );
    await Promise.all(
      ['custom', 'polymorphic', 'duplicate'].map(async (mode) => {
        const link = {
          name: mode === 'custom' ? 'Account__c' : 'AccountId',
          relationshipName: 'Account',
          referenceTo: mode === 'polymorphic' ? ['Account', 'User'] : ['Account'],
        };
        const result = await bindReportFieldPath('Opportunity.Account.Name', 'Account.Name', async (name) => ({
          name,
          fields: mode === 'duplicate' ? [link, link] : [link],
        }));
        expect(result.status).to.equal(mode === 'duplicate' ? 'ambiguous' : 'target-unknown');
      })
    );
  });

  it('matches exact Analytics column keys and shares schema requests within a resolution', async () => {
    let calls = 0;
    const observer = createTargetReportSchemaObserver(async (name) => {
      calls++;
      return {
        attributes: { reportType: name },
        reportMetadata: { reportType: { type: name } },
        reportTypeMetadata: {
          categories: [
            {
              columns: {
                AMOUNT: { fullyQualifiedName: 'Opportunity.Amount', entityColumnName: 'Opportunity.Amount' },
                ACCOUNT_NAME: { fullyQualifiedName: 'Opportunity.Account.Name', entityColumnName: 'Account.Name' },
              },
            },
          ],
        },
      };
    }, describeObject);
    const results = await Promise.all(
      [
        'ReportSchema:Opportunity',
        'ReportColumn:Opportunity:AMOUNT',
        'ReportColumn:Opportunity:ACCOUNT_NAME',
        'ReportColumn:Opportunity:Amount',
      ].map((r) => observer(r, evidence))
    );
    expect(results.map((r) => r.status)).to.deep.equal([
      'target-present',
      'target-present',
      'target-present',
      'target-unknown',
    ]);
    expect(calls).to.equal(1);
    expect(results[2].boundReferences).to.include('CustomField:Opportunity.AccountId');
  });

  it('keeps duplicate column keys ambiguous and missing mapping facts unknown', async () => {
    const observer = createTargetReportSchemaObserver(
      async (name): Promise<TargetReportSchemaDescription> => ({
        attributes: { reportType: name },
        reportMetadata: { reportType: { type: name } },
        reportTypeMetadata: {
          categories: [
            { columns: { AMOUNT: {}, FORMULA: { entityColumnName: 'Opportunity.Amount' } } },
            { columns: { AMOUNT: {} } },
          ],
        },
      }),
      describeObject
    );
    expect((await observer('ReportColumn:Opportunity:AMOUNT', evidence)).status).to.equal('ambiguous');
    expect((await observer('ReportColumn:Opportunity:FORMULA', evidence)).status).to.equal('target-unknown');
  });
});
