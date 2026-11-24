import { expect } from 'chai';
import { describe, it } from 'mocha';
import { parsePolicyMetadata } from '../../../src/parsers/policy-metadata-parser.js';

describe('Policy metadata parser', () => {
  it('retains explicit role hierarchy dependencies', () => {
    expect([
      ...parsePolicyMetadata('Role', 'Operations', '<Role><parentRole>Executive</parentRole></Role>'),
    ]).to.deep.equal(['Role:Executive']);
  });

  it('extracts direct fields and permissions without reading string literals as dependencies', () => {
    const dependencies = parsePolicyMetadata(
      'ValidationRule',
      'Parcel__c.Required',
      '<ValidationRule><fullName>Required</fullName><errorConditionFormula>AND(ISBLANK(Code__c), NOT($Permission.Bypass), "Ignored__c" = "Ignored__c", Parent__r.Other__c = 1)</errorConditionFormula></ValidationRule>'
    );
    expect([...dependencies].sort()).to.deep.equal([
      'CustomField:Parcel__c.Code__c',
      'CustomObject:Parcel__c',
      'CustomPermission:Bypass',
    ]);
  });

  it('rejects a mismatched decomposed rule identity', () => {
    expect(() =>
      parsePolicyMetadata(
        'ValidationRule',
        'Parcel__c.Required',
        '<ValidationRule><fullName>Different</fullName></ValidationRule>'
      )
    ).to.throw('fullName does not match');
  });

  it('rejects invalid XML and the wrong metadata root', () => {
    expect(() => parsePolicyMetadata('Role', 'Operations', '<Role>')).to.throw('Invalid Role XML');
    expect(() =>
      parsePolicyMetadata('Role', 'Operations', '<Profile><fullName>Operations</fullName></Profile>')
    ).to.throw('Missing Role root');
  });
});
