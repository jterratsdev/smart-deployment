import { expect } from 'chai';
import { describe, it } from 'mocha';
import { parseUiDefinition } from '../../../src/parsers/ui-definition-parser.js';

describe('UI definition references', () => {
  it('distinguishes an object tab from the object with the same name', () => {
    expect([
      ...parseUiDefinition('CustomTab', 'Bear__c', '<CustomTab><customObject>true</customObject></CustomTab>'),
    ]).to.deep.equal(['CustomObject:Bear__c']);
    expect([
      ...parseUiDefinition(
        'CustomApplication',
        'Bears',
        '<CustomApplication><tabs>Bear__c</tabs><utilityBar>Tools</utilityBar></CustomApplication>'
      ),
    ]).to.have.members(['CustomTab:Bear__c', 'FlexiPage:Tools']);
  });
  it('qualifies action targets and preserves local Aura identity', () => {
    const refs = parseUiDefinition(
      'QuickAction',
      'Account.NewContact',
      '<QuickAction><targetObject>Contact</targetObject><targetRecordType>Business</targetRecordType><targetParentField>AccountId</targetParentField><lightningComponent>c:Editor</lightningComponent></QuickAction>'
    );
    expect([...refs]).to.have.members([
      'CustomObject:Account',
      'CustomObject:Contact',
      'RecordType:Contact.Business',
      'CustomField:Contact.AccountId',
      'AuraDefinitionBundle:Editor',
    ]);
  });
  it('qualifies record type fields and business processes with their owner', () => {
    expect([
      ...parseUiDefinition(
        'RecordType',
        'Opportunity.Sales',
        '<RecordType><businessProcess>Sales</businessProcess><picklistValues><picklist>StageName</picklist></picklistValues></RecordType>'
      ),
    ]).to.have.members([
      'CustomObject:Opportunity',
      'BusinessProcess:Opportunity.Sales',
      'CustomField:Opportunity.StageName',
    ]);
  });
  it('keeps links scoped to the owner without guessing URL references', () => {
    expect([
      ...parseUiDefinition('WebLink', 'Account.Help', '<WebLink><url>https://example.com/Contact</url></WebLink>'),
    ]).to.deep.equal(['CustomObject:Account']);
  });
  it('rejects malformed XML and wrong roots', () => {
    expect(() => parseUiDefinition('CustomTab', 'Bad', '<CustomTab>')).to.throw('Invalid');
    expect(() => parseUiDefinition('CustomTab', 'Bad', '<QuickAction><type>Create</type></QuickAction>')).to.throw(
      'Missing'
    );
  });
});
