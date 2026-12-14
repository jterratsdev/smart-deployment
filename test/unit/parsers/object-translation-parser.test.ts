import { expect } from 'chai';
import { describe, it } from 'mocha';
import { parseFieldTranslation, parseObjectTranslation } from '../../../src/parsers/object-translation-parser.js';

describe('object translation parser', () => {
  it('binds translated definitions to their owning object without treating translated text as references', () => {
    const result = parseObjectTranslation(
      'pkg__Invoice__c-es_MX',
      `<CustomObjectTranslation>
      <layouts><layout>Invoice Layout</layout></layouts>
      <recordTypes><name>Business</name><label>Empresa</label></recordTypes>
      <validationRules><name>Require_Amount</name></validationRules>
      <quickActions><name>Pay</name></quickActions><webLinks><name>Help</name></webLinks>
      <fields><name>Amount__c</name><label>Importe</label></fields>
    </CustomObjectTranslation>`
    );
    expect([...result]).to.have.members([
      'CustomObject:pkg__Invoice__c',
      'Layout:pkg__Invoice__c-Invoice Layout',
      'RecordType:pkg__Invoice__c.Business',
      'ValidationRule:pkg__Invoice__c.Require_Amount',
      'QuickAction:pkg__Invoice__c.Pay',
      'WebLink:pkg__Invoice__c.Help',
      'CustomField:pkg__Invoice__c.Amount__c',
    ]);
  });

  it('preserves standard aliases for target resolution in both translation formats', () => {
    const xml = '<CustomFieldTranslation><name>rating_account</name></CustomFieldTranslation>';
    expect(parseFieldTranslation('Account-en_US', xml)).to.equal('TranslationField:Account:rating_account');
    expect(parseFieldTranslation('Lead-en_US', xml)).to.equal('TranslationField:Lead:rating_account');
    expect(parseFieldTranslation('Account-de', xml.replace('rating_account', 'rating__c'))).to.equal(
      'CustomField:Account.rating__c'
    );
    expect([
      ...parseObjectTranslation(
        'Account-es',
        '<CustomObjectTranslation><standardFields><name>rating_account</name></standardFields></CustomObjectTranslation>'
      ),
    ]).to.include('TranslationField:Account:rating_account');
  });

  it('retains unknown standard-field translation aliases as unresolved identities', () => {
    expect(
      parseFieldTranslation(
        'Account-de',
        '<CustomFieldTranslation><name>account_number</name></CustomFieldTranslation>'
      )
    ).to.equal('TranslationField:Account:account_number');
    expect(
      parseFieldTranslation('Invoice__c-de', '<CustomFieldTranslation><name>Amount__c</name></CustomFieldTranslation>')
    ).to.equal('CustomField:Invoice__c.Amount__c');
  });

  it('rejects malformed XML, wrong roots and invalid identities', () => {
    expect(() => parseObjectTranslation('Account-de', '<CustomObjectTranslation>')).to.throw('Invalid');
    expect(() => parseObjectTranslation('Account-de', '<Other/>')).to.throw('Missing');
    expect(() => parseObjectTranslation('Account', '<CustomObjectTranslation/>')).to.throw('identity');
    expect(() => parseFieldTranslation('Account-de', '<CustomFieldTranslation/>')).to.throw('requires a name');
    expect([...parseObjectTranslation('Account-de', '<CustomObjectTranslation/>')]).to.deep.equal([
      'CustomObject:Account',
    ]);
  });
});
