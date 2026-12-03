import { expect } from 'chai';
import { buildFieldListReference, parseSoqlReference } from '../../../src/parsers/dynamic-query-reference.js';

describe('dynamic query references', () => {
  it('keeps the root object and address fields outside a child query', () => {
    const query =
      'SELECT ID, BillingStreet, BillingCity, BillingState, BillingPostalCode, (SELECT ID, MailingStreet, MailingCity, MailingState, MailingPostalCode FROM Contacts) FROM Account';
    expect(parseSoqlReference(query, 'apex-string')).to.deep.equal({
      objectName: 'Account',
      fieldNames: ['BillingStreet', 'BillingCity', 'BillingState', 'BillingPostalCode'],
      rawQuery: query,
      origin: 'apex-string',
      confidence: 'low',
    });
  });

  it('retains fields after nested and multiple child queries without guessing relationship types', () => {
    const query =
      'SELECT Name, (SELECT LastName, (SELECT Subject FROM Cases) FROM Contacts), BillingCity, (SELECT Name FROM Opportunities), Industry FROM Account';
    const result = parseSoqlReference(query, 'apex-string');
    expect(result?.objectName).to.equal('Account');
    expect(result?.fieldNames).to.deep.equal(['Name', 'BillingCity', 'Industry']);
    expect(result?.confidence).to.equal('low');
  });

  it('does not mistake function arguments, commas or quoted FROM text for root fields', () => {
    const result = parseSoqlReference(
      "SELECT Name, DISTANCE(Location__c, GEOLOCATION(1, 2), 'mi'), FORMAT(Amount), 'text, fake FROM Contact', Industry FROM Account",
      'apex-string'
    );
    expect(result?.objectName).to.equal('Account');
    expect(result?.fieldNames).to.deep.equal(['Name', 'Industry']);
    expect(result?.confidence).to.equal('low');
  });

  it('keeps escaped quotes and parentheses in child literals inside the child scope', () => {
    const result = parseSoqlReference(
      "SELECT Name, (SELECT LastName FROM Contacts WHERE LastName = 'O\\'Brien), FROM Wrong') , Industry FROM Account",
      'apex-string'
    );
    expect(result?.objectName).to.equal('Account');
    expect(result?.fieldNames).to.deep.equal(['Name', 'Industry']);
  });

  it('preserves simple queries, source information and ignores Id case insensitively', () => {
    const source = { recordName: 'Config.Default', fieldName: 'Query__c' };
    expect(
      parseSoqlReference('select Id, ID, id, Name, Status__c, Name from Account', 'custom-metadata-value', source)
    ).to.deep.equal({
      objectName: 'Account',
      fieldNames: ['Name', 'Status__c'],
      rawQuery: 'select Id, ID, id, Name, Status__c, Name from Account',
      confidence: 'high',
      origin: 'custom-metadata-value',
      source,
    });
    expect(buildFieldListReference('Account', 'ID, Name, Status__c', 'apex-constant')?.fieldNames).to.deep.equal([
      'Name',
      'Status__c',
    ]);
  });

  it('returns an unresolved reference when the only FROM belongs to a child query', () => {
    const result = parseSoqlReference('SELECT Name, (SELECT LastName FROM Contacts)', 'apex-string');
    expect(result?.objectName).to.equal(undefined);
    expect(result?.fieldNames).to.deep.equal([]);
    expect(result?.confidence).to.equal('low');
  });

  it('retains the known root object when only a child is selected', () => {
    const result = parseSoqlReference('SELECT (SELECT Name FROM Contacts) FROM Account', 'apex-string');
    expect(result?.objectName).to.equal('Account');
    expect(result?.fieldNames).to.deep.equal([]);
    expect(result?.confidence).to.equal('low');
  });

  it('does not claim fields for unbalanced selections or nonqueries', () => {
    expect(
      parseSoqlReference('SELECT Name, (SELECT LastName FROM Contacts FROM Account', 'apex-string')?.objectName
    ).to.equal(undefined);
    expect(parseSoqlReference('Name, Status__c', 'apex-string')).to.equal(null);
  });
});
