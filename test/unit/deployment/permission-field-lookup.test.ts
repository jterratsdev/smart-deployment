import { expect } from 'chai';
import { describe, it } from 'mocha';
import type { Connection } from '@salesforce/core';
import { createTargetPermissionFieldLookup } from '../../../src/deployment/target-permission-field-lookup.js';

const definition = { QualifiedApiName: 'Attachment', EntityDefinition: { QualifiedApiName: 'Idea' } };
const grant = { Field: 'Idea.Attachment', SobjectType: 'Idea', PermissionsRead: true, PermissionsEdit: false };
describe('Permission field lookup boundary', () => {
  it('requires exact complete definition and grant responses and rejects unsafe query identifiers', async () => {
    let calls = 0;
    let definitionDone = true;
    let grantDone = true;
    let currentDefinition = definition;
    let currentGrant = grant;
    // A minimal SDK transport double; production receives the authenticated Connection.
    const connection = {
      tooling: {
        query: async (query: string) => {
          calls++;
          expect(query).to.include("QualifiedApiName = 'Attachment'");
          return { done: definitionDone, records: [currentDefinition] };
        },
      },
      query: async (query: string) => {
        calls++;
        expect(query).to.include("Field = 'Idea.Attachment'");
        return { done: grantDone, records: [currentGrant] };
      },
    } as unknown as Connection;
    const lookup = createTargetPermissionFieldLookup(connection);
    expect(await lookup('Idea', 'Attachment')).to.deep.equal({
      owner: 'Idea',
      field: 'Attachment',
      hasDefinition: true,
      hasGrant: true,
    });
    definitionDone = false;
    expect((await lookup('Idea', 'Attachment'))?.hasDefinition).to.equal(false);
    definitionDone = true;
    grantDone = false;
    expect((await lookup('Idea', 'Attachment'))?.hasGrant).to.equal(false);
    grantDone = true;
    currentDefinition = { ...definition, EntityDefinition: { QualifiedApiName: 'Other' } };
    currentGrant = { ...grant, PermissionsRead: false };
    const mismatch = await lookup('Idea', 'Attachment');
    expect(mismatch?.hasDefinition).to.equal(false);
    expect(mismatch?.hasGrant).to.equal(false);
    const before = calls;
    expect(await lookup("Idea' OR x = '", 'Attachment')).to.equal(undefined);
    expect(await lookup('Idea', 'Attachment/other')).to.equal(undefined);
    expect(calls).to.equal(before);
  });
});
