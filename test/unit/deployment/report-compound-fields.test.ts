import { expect } from 'chai';
import { describe, it } from 'mocha';
import { bindReportFieldPath } from '../../../src/deployment/target-report-field-path.js';

describe('Report compound component fields', () => {
  it('requires observed membership and a unique parent for custom component fields', async () => {
    await Promise.all(
      ['valid', 'no-membership', 'missing-parent', 'duplicate-parent'].map(async (mode) => {
        const result = await bindReportFieldPath(
          'Property__c.Location__Latitude__s',
          'Property__c.Location__Latitude__s',
          async (name) => ({
            name,
            fields: [
              {
                name: 'Location__Latitude__s',
                compoundFieldName: mode === 'no-membership' ? undefined : 'Location__c',
              },
              ...(mode === 'missing-parent' ? [] : [{ name: 'Location__c' }]),
              ...(mode === 'duplicate-parent' ? [{ name: 'Location__c' }] : []),
            ],
          })
        );
        expect(result.status, mode).to.equal(
          mode === 'valid' ? 'target-present' : mode === 'duplicate-parent' ? 'ambiguous' : 'target-unknown'
        );
        if (result.status === 'target-present')
          expect(result.boundReferences).to.have.members([
            'CustomObject:Property__c',
            'CustomField:Property__c.Location__Latitude__s',
            'CustomField:Property__c.Location__c',
          ]);
      })
    );
  });

  it('retains the parent when Analytics directly names a standard compound component', async () => {
    const result = await bindReportFieldPath('Contact.FirstName', 'Contact.FirstName', async (name) => ({
      name,
      fields: [{ name: 'FirstName', compoundFieldName: 'Name' }, { name: 'Name' }],
    }));
    expect(result.status).to.equal('target-present');
    if (result.status === 'target-present') expect(result.boundReferences).to.include('CustomField:Contact.Name');
  });
});
