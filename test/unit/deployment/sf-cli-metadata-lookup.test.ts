import { expect } from 'chai';
import { describe, it } from 'mocha';
import { SfCliMetadataLookup } from '../../../src/deployment/sf-cli-metadata-lookup.js';
import { DynamicQueryLookupUnavailableError } from '../../../src/deployment/dynamic-query-lookup-error.js';

describe('SfCliMetadataLookup', () => {
  it('classifies a Data API NOT_FOUND as unverified rather than a missing field', async () => {
    const lookup = new SfCliMetadataLookup(async () => {
      throw Object.assign(new Error('CLI failure with internal details'), {
        stdout: JSON.stringify({ status: 1, name: 'NOT_FOUND', message: 'The requested resource does not exist' }),
      });
    });
    let caught: unknown;
    try {
      await lookup.hasCustomField('org', 'Flow', 'Metadata');
    } catch (error) {
      caught = error;
    }
    expect(caught).to.be.instanceOf(DynamicQueryLookupUnavailableError);
    expect((caught as Error).message)
      .to.include('Flow')
      .and.not.include('internal details');
  });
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

  it('preserves authentication failures and malformed CLI error payloads', async () => {
    for (const stdout of ['not JSON', 'null', '{"status":1,"name":"INVALID_SESSION_ID"}']) {
      const failure = Object.assign(new Error('CLI failed'), { stdout });
      const lookup = new SfCliMetadataLookup(async () => {
        throw failure;
      });
      let caught: unknown;
      try {
        await lookup.hasCustomField('org', 'Flow', 'Metadata');
      } catch (error) {
        caught = error;
      }
      expect(caught).to.equal(failure);
    }
  });
});
