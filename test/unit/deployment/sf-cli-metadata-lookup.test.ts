import { expect } from 'chai';
import { describe, it } from 'mocha';
import { SfCliMetadataLookup } from '../../../src/deployment/sf-cli-metadata-lookup.js';

describe('SfCliMetadataLookup', () => {
  it('finds compound name constituents through object describe instead of FieldDefinition', async () => {
    const lookup = new SfCliMetadataLookup(async (_file, args) => {
      expect(args).to.deep.equal(['sobject', 'describe', '--sobject', 'Contact', '--target-org', 'org', '--json']);
      return {
        stdout: JSON.stringify({ status: 0, result: { fields: [{ name: 'FirstName' }, { name: 'LastName' }] } }),
      };
    });
    expect(await lookup.hasCustomField('org', 'Contact', 'FirstName')).to.equal(true);
  });

  it('matches field API names case-insensitively', async () => {
    const lookup = new SfCliMetadataLookup(async () => ({
      stdout: JSON.stringify({ status: 0, result: { fields: [{ name: 'External_Id__c' }] } }),
    }));
    expect(await lookup.hasCustomField('org', 'Account', 'external_id__c')).to.equal(true);
    expect(await lookup.hasCustomField('org', 'Account', 'Missing__c')).to.equal(false);
  });

  it('does not treat an unsuccessful or malformed describe as a missing field', async () => {
    for (const output of [{ status: 1 }, { status: 0, result: {} }, { status: 0, result: { fields: [{}] } }]) {
      const lookup = new SfCliMetadataLookup(async () => ({ stdout: JSON.stringify(output) }));
      let failure: unknown;
      try {
        await lookup.hasCustomField('org', 'Contact', 'FirstName');
      } catch (error) {
        failure = error;
      }
      expect(failure).to.be.instanceOf(Error);
    }
  });

  it('propagates CLI failures instead of reporting nonexistent metadata', async () => {
    const failure = new Error('Describe unavailable');
    const lookup = new SfCliMetadataLookup(async () => {
      throw failure;
    });
    let caught: unknown;
    try {
      await lookup.hasCustomField('org', 'Contact', 'FirstName');
    } catch (error) {
      caught = error;
    }
    expect(caught).to.equal(failure);
  });
});
