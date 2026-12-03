import { expect } from 'chai';
import { describe, it } from 'mocha';
import { createTargetReportSchemaObserver } from '../../../src/deployment/target-report-schema-observer.js';
import type { ReferenceEvidence } from '../../../src/types/reference-resolution.js';

const evidence: ReferenceEvidence = {
  orgId: '00D123',
  principal: '005123',
  apiVersion: '67.0',
  resolver: 'test',
  source: 'test',
  observedAt: '2026-12-03T00:00:00.000Z',
  completeness: 'positive-only',
};

describe('Custom report joined columns', () => {
  it('requires matching report tables, joins and column evidence and retains the local foreign key', async () => {
    await Promise.all(
      ['valid', 'wrong-report', 'wrong-table', 'wrong-key', 'missing-column', 'duplicate', 'wrong-field'].map(
        async (mode) => {
          const observer = createTargetReportSchemaObserver(
            async (name) => ({
              attributes: { reportType: name },
              reportMetadata: { reportType: { type: name } },
              reportTypeMetadata: {
                objects: [{ apiName: 'Account' }, { apiName: 'Contact' }],
                apiCustomReportTypeDetail: {
                  apiName: mode === 'wrong-report' ? 'Other' : 'Accounts',
                  objects: [
                    { entityApiName: 'Account', joinType: 'root' },
                    {
                      entityApiName: mode === 'wrong-table' ? 'Opportunity' : 'Contact',
                      joinType: 'inner',
                      foreignKeyField: mode === 'wrong-key' ? 'CreatedBy' : 'Account',
                    },
                  ],
                },
                categories:
                  mode === 'missing-column'
                    ? []
                    : [
                        {
                          columns: {
                            'Contact.Name': {
                              fullyQualifiedName: 'Contact.Name',
                              entityColumnName: mode === 'wrong-field' ? 'Account.Name' : 'Contact.Name',
                            },
                          },
                        },
                      ],
              },
            }),
            async (name) =>
              name === 'Account'
                ? {
                    name,
                    fields: [],
                    childRelationships: [
                      { relationshipName: 'Contacts', childSObject: 'Contact', field: 'AccountId' },
                      ...(mode === 'duplicate'
                        ? [{ relationshipName: 'Contacts', childSObject: 'Contact', field: 'OtherId' }]
                        : []),
                    ],
                  }
                : {
                    name,
                    fields: [
                      { name: 'Name' },
                      { name: 'AccountId', relationshipName: 'Account', referenceTo: ['Account'] },
                    ],
                  }
          );
          const result = await observer('ReportColumn:Accounts__c:Account.Contacts%24Name', evidence);
          expect(result.status, mode).to.equal(
            mode === 'valid' ? 'target-present' : mode === 'duplicate' ? 'ambiguous' : 'target-unknown'
          );
          if (mode === 'valid')
            expect(result.boundReferences).to.have.members([
              'CustomObject:Account',
              'CustomObject:Contact',
              'CustomField:Contact.AccountId',
              'CustomField:Contact.Name',
            ]);
        }
      )
    );
  });
});
