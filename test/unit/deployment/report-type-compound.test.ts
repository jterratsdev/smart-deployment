import { expect } from 'chai';
import { describe, it } from 'mocha';
import { createTargetReportColumnObserver } from '../../../src/deployment/target-report-column-observer.js';
import type { ReferenceEvidence } from '../../../src/types/reference-resolution.js';

const evidence: ReferenceEvidence = {
  orgId: 'org',
  principal: 'user',
  apiVersion: '67.0',
  resolver: 'test',
  source: 'test',
  observedAt: '2026-12-04T00:00:00.000Z',
  completeness: 'positive-only',
};

describe('Custom report type compound columns', () => {
  it('retains the compound parent and join fields only with unique schema membership', async () => {
    await Promise.all(
      ['valid', 'no-membership', 'missing-parent', 'duplicate-parent', 'wrong-join'].map(async (mode) => {
        const observer = createTargetReportColumnObserver(
          async (name) =>
            name === 'Account'
              ? {
                  name,
                  fields: [{ name: 'Id' }],
                  childRelationships: [{ relationshipName: 'Contacts', childSObject: 'Contact', field: 'AccountId' }],
                }
              : {
                  name,
                  fields: [
                    { name: 'AccountId', relationshipName: 'Account', referenceTo: ['Account'] },
                    {
                      name: 'Location__Latitude__s',
                      compoundFieldName: mode === 'no-membership' ? undefined : 'Location__c',
                    },
                    ...(mode === 'missing-parent' ? [] : [{ name: 'Location__c' }]),
                    ...(mode === 'duplicate-parent' ? [{ name: 'Location__c' }] : []),
                  ],
                },
          async () => ({
            reportTypeMetadata: {
              objects: [{ apiName: 'Account' }, { apiName: 'Contact' }],
              apiCustomReportTypeDetail: {
                apiName: 'Accounts',
                objects: [
                  { entityApiName: 'Account' },
                  { entityApiName: 'Contact', foreignKeyField: mode === 'wrong-join' ? 'OtherId' : 'Account' },
                ],
              },
              categories: [],
            },
          })
        );
        const result = await observer('ReportTypeColumn:Accounts:Account.Contacts:Location__Latitude__s', evidence);
        expect(result.status, mode).to.equal(
          mode === 'valid' ? 'target-present' : mode === 'duplicate-parent' ? 'ambiguous' : 'target-unknown'
        );
        if (result.status === 'target-present')
          expect(result.boundReferences).to.have.members([
            'CustomObject:Account',
            'CustomObject:Contact',
            'CustomField:Contact.AccountId',
            'CustomField:Contact.Location__Latitude__s',
            'CustomField:Contact.Location__c',
          ]);
      })
    );
  });
});
