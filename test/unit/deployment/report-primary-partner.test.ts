import { expect } from 'chai';
import { describe, it } from 'mocha';
import { bindReportPrimaryPartner } from '../../../src/deployment/target-report-primary-partner.js';
import type { TargetObjectDescription } from '../../../src/deployment/target-object-schema.js';
import type { TargetReportDescription } from '../../../src/deployment/target-report-projection.js';

function fixture() {
  const opportunity: TargetObjectDescription = {
    name: 'Opportunity',
    fields: [],
    childRelationships: [
      { childSObject: 'OpportunityPartner', field: 'OpportunityId', relationshipName: 'OpportunityPartnersFrom' },
    ],
  };
  const partner: TargetObjectDescription = {
    name: 'OpportunityPartner',
    fields: [
      { name: 'OpportunityId', relationshipName: 'Opportunity', referenceTo: ['Opportunity'] },
      { name: 'AccountToId', relationshipName: 'AccountTo', referenceTo: ['Account'] },
      { name: 'IsPrimary' },
    ],
  };
  const account: TargetObjectDescription = { name: 'Account', fields: [{ name: 'Name', nameField: true }] };
  const report: TargetReportDescription = {
    reportTypeMetadata: {
      objects: [],
      apiCustomReportTypeDetail: { apiName: 'Example', objects: [] },
      categories: [
        {
          columns: {
            'OCR_Opportunity.PrimaryPartnerAccount.Name': {
              fullyQualifiedName: 'OCR_Opportunity.PrimaryPartnerAccount.Name',
              entityColumnName: 'Account.Name',
              lookupParentEntity: 'Account',
              isCustom: false,
              isLookup: true,
              dataType: 'string',
            },
          },
        },
      ],
    },
  };
  const describeObject = async (name: string) => [partner, account].find((schema) => schema.name === name);
  return { opportunity, partner, account, report, describeObject };
}

describe('Report primary partner lookup', () => {
  it('preserves the primary partner join and account name prerequisites', async () => {
    const value = fixture();
    const result = await bindReportPrimaryPartner(
      value.opportunity,
      'OCR_Opportunity',
      value.report,
      value.describeObject
    );
    expect(result.status).to.equal('target-present');
    if (result.status !== 'target-present') throw new Error('Missing binding');
    expect(result.boundReferences).to.include.members([
      'CustomField:OpportunityPartner.OpportunityId',
      'CustomField:OpportunityPartner.AccountToId',
      'CustomField:OpportunityPartner.IsPrimary',
      'CustomField:Account.Name',
    ]);
    expect(result.boundReferences).not.to.include('CustomField:Opportunity.PartnerAccountId');
  });
  for (const mode of [
    'wrong-owner',
    'missing-join',
    'wrong-account',
    'missing-primary',
    'wrong-column',
    'duplicate-key',
  ])
    it(`rejects ${mode}`, async () => {
      const value = fixture();
      if (mode === 'wrong-owner') value.opportunity.name = 'Contact';
      if (mode === 'missing-join') value.opportunity.childRelationships = [];
      if (mode === 'wrong-account') value.partner.fields[1].referenceTo = ['Contact'];
      if (mode === 'missing-primary') value.partner.fields.pop();
      if (mode === 'wrong-column')
        value.report.reportTypeMetadata.categories[0].columns[
          'OCR_Opportunity.PrimaryPartnerAccount.Name'
        ].entityColumnName = 'Contact.Name';
      if (mode === 'duplicate-key') value.partner.fields.push(value.partner.fields[0]);
      const result = await bindReportPrimaryPartner(
        value.opportunity,
        'OCR_Opportunity',
        value.report,
        value.describeObject
      );
      expect(result.status).to.equal(mode === 'duplicate-key' ? 'ambiguous' : 'target-unknown');
    });
});
