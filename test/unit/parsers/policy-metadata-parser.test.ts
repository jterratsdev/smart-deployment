import { expect } from 'chai';
import { describe, it } from 'mocha';
import { parsePolicyMetadata } from '../../../src/parsers/policy-metadata-parser.js';

describe('Policy metadata parser', () => {
  it('keeps public group labels separate from source identities and preserves both permission set reference kinds', () => {
    expect([
      ...parsePolicyMetadata(
        'Group',
        'Support',
        '<Group><name>Support Team</name><doesIncludeBosses>false</doesIncludeBosses></Group>'
      ),
    ]).to.deep.equal([]);
    expect([
      ...parsePolicyMetadata(
        'PermissionSetGroup',
        'Seller',
        `<PermissionSetGroup><label>Seller</label>
      <permissionSets>Read</permissionSets><permissionSets>pkg__Edit</permissionSets><permissionSets>Read</permissionSets>
      <mutingPermissionSets>Restricted</mutingPermissionSets><hasActivationRequired>false</hasActivationRequired><status>Updated</status></PermissionSetGroup>`
      ),
    ]).to.have.members(['PermissionSet:Read', 'PermissionSet:pkg__Edit', 'MutingPermissionSet:Restricted']);
  });

  it('rejects malformed group definitions and member references', () => {
    for (const xml of [
      '<Group/>',
      '<Group><name>Label</name><doesIncludeBosses>yes</doesIncludeBosses></Group>',
      '<Group><name>Label</name><doesIncludeBosses>true</doesIncludeBosses><fullName>Other</fullName></Group>',
    ])
      expect(() => parsePolicyMetadata('Group', 'Support', xml)).to.throw();
    for (const content of [
      '<permissionSets/>',
      '<permissionSets><name>Read</name></permissionSets>',
      '<mutingPermissionSets>../Other</mutingPermissionSets>',
      '<hasActivationRequired>yes</hasActivationRequired>',
      '<status>Ready</status>',
      '<fullName>Other</fullName>',
    ])
      expect(() =>
        parsePolicyMetadata(
          'PermissionSetGroup',
          'Seller',
          `<PermissionSetGroup><label>Seller</label>${content}</PermissionSetGroup>`
        )
      ).to.throw();
  });

  it('retains object dependencies for enabled and disabled topic settings', () => {
    for (const value of ['true', 'false', '1', '0']) {
      expect([
        ...parsePolicyMetadata(
          'TopicsForObjects',
          'Parcel__c',
          `<TopicsForObjects><entityApiName>Parcel__c</entityApiName><enableTopics>${value}</enableTopics></TopicsForObjects>`
        ),
      ]).to.deep.equal(['CustomObject:Parcel__c']);
    }
  });

  it('rejects incomplete or mismatched topic settings and multiple roots', () => {
    for (const xml of [
      '<TopicsForObjects><entityApiName>Other</entityApiName><enableTopics>true</enableTopics></TopicsForObjects>',
      '<TopicsForObjects><entityApiName>Account</entityApiName></TopicsForObjects>',
      '<TopicsForObjects><entityApiName>Account</entityApiName><enableTopics>yes</enableTopics></TopicsForObjects>',
      '<TopicsForObjects><entityApiName>Account</entityApiName><enableTopics>true</enableTopics><enableTopics>false</enableTopics></TopicsForObjects>',
      '<TopicsForObjects/><TopicsForObjects/>',
      '<Role/>',
      '<TopicsForObjects>',
    ])
      expect(() => parsePolicyMetadata('TopicsForObjects', 'Account', xml)).to.throw();
  });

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
