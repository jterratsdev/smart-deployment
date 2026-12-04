import { expect } from 'chai';
import { describe, it } from 'mocha';
import { SfTargetReferenceProvider } from '../../../src/deployment/sf-target-reference-provider.js';
import type { TargetObjectDescription } from '../../../src/deployment/target-object-schema.js';

describe('Target junction layout columns', () => {
  const reference = 'LayoutRelatedListColumn:Session__c:Session_Speaker__c.Session__c:Speaker__c.NAME';
  function fixture() {
    const schemas: Record<string, TargetObjectDescription> = {
      ['Session_Speaker__c']: {
        name: 'Session_Speaker__c',
        fields: [
          { name: 'Session__c', referenceTo: ['Session__c'] },
          { name: 'Speaker__c', relationshipName: 'Speaker__r', referenceTo: ['Speaker__c'] },
        ],
      },
      ['Speaker__c']: { name: 'Speaker__c', fields: [{ name: 'Name' }] },
    };
    const list = {
      sobject: 'Session_Speaker__c',
      field: 'Session__c',
      columns: [{ field: 'Speaker__c.Name', fieldApiName: 'Speaker__r.Name' }],
    };
    const connection = {
      identity: async () => ({ orgId: 'org', principal: 'user' }),
      describe: async (name: string) => schemas[name],
      layouts: async () => ({ layouts: [{ relatedLists: [list] }] }),
      tabs: async () => [],
      matchingRules: async () => ({ records: [], done: true }),
    };
    const provider = new SfTargetReferenceProvider({ connect: async () => connection });
    return {
      schemas,
      list,
      connection,
      resolve: async () => (await provider.resolve([reference], 'org', '67.0')).observations[0],
    };
  }

  it('binds the observed column and retains both relationships and the final field', async () => {
    const result = await fixture().resolve();
    expect(result.status).to.equal('target-present');
    expect(result.boundReferences).to.have.members([
      'CustomObject:Session__c',
      'CustomObject:Session_Speaker__c',
      'CustomField:Session_Speaker__c.Session__c',
      'CustomField:Session_Speaker__c.Speaker__c',
      'CustomObject:Speaker__c',
      'CustomField:Speaker__c.Name',
    ]);
    expect(result.evidence).to.include({ orgId: 'org', principal: 'user', apiVersion: '67.0' });
  });

  it('does not resolve a column from a different related list', async () => {
    const f = fixture();
    f.list.field = 'Other__c';
    expect((await f.resolve()).status).to.equal('target-unknown');
  });

  it('does not infer a parent from an ambiguous relationship', async () => {
    const f = fixture();
    f.schemas.Session_Speaker__c.fields[1].referenceTo!.push('Other__c');
    expect((await f.resolve()).status).to.equal('target-unknown');
  });

  it('does not resolve a column whose target field is missing', async () => {
    const f = fixture();
    f.schemas.Speaker__c.fields = [];
    expect((await f.resolve()).status).to.equal('target-unknown');
  });

  it('keeps the guard when layouts are inaccessible', async () => {
    const f = fixture();
    f.connection.layouts = async () => {
      throw new Error('Unavailable');
    };
    expect((await f.resolve()).status).to.equal('target-unknown');
  });
});
