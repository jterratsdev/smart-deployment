import { expect } from 'chai';
import { describe, it } from 'mocha';
import { readTargetListViewInventory } from '../../../src/deployment/target-list-view-inventory.js';
import { createTargetListViewSnapshotLookup } from '../../../src/deployment/target-list-view-snapshot.js';
import { createTargetListViewFilterObserver } from '../../../src/deployment/target-list-view-filter-observer.js';
import { listViewFilterReference } from '../../../src/dependencies/list-view-filter-reference.js';

describe('List view inventory fallback', () => {
  const id = '00B000000000001AAA';
  const empty = { done: true, sobjectType: 'User', listviews: [] };
  const record = { Id: id, DeveloperName: 'AdminUsers', SobjectType: 'User' };

  it('binds User profile filter using a queried identity when REST inventory is empty', async () => {
    const filters = [{ field: 'CORE.PROFILE.NAME', operation: 'equals', value: 'System Administrator' }];
    const metadata = { fullName: 'User.AdminUsers', filterScope: 'Everything', filters };
    const lookup = createTargetListViewSnapshotLookup({
      list: async (owner) =>
        readTargetListViewInventory(
          owner,
          async () => empty,
          async (soql) => {
            expect(soql).to.equal("SELECT Id, DeveloperName, SobjectType FROM ListView WHERE SobjectType = 'User'");
            return { done: true, records: [record] };
          }
        ),
      metadata: async () => metadata,
      describe: async (owner, viewId) => {
        expect(owner).to.equal('User');
        expect(viewId).to.equal(id);
        return {
          id: id.slice(0, 15),
          sobjectType: 'User',
          columns: [],
          whereCondition: {
            field: 'Profile.Name',
            operator: 'equals',
            values: ["'System Administrator'"],
          },
        };
      },
    });
    const observer = createTargetListViewFilterObserver(
      async (owner) =>
        owner === 'User'
          ? { name: 'User', fields: [{ name: 'ProfileId', relationshipName: 'Profile', referenceTo: ['Profile'] }] }
          : { name: 'Profile', fields: [{ name: 'Name' }] },
      lookup
    );
    const result = await observer(
      listViewFilterReference('User.AdminUsers', { scope: 'Everything', logic: '', filters }, 0),
      {
        resolver: 'test',
        source: 'test',
        observedAt: '2026-12-10T00:00:00Z',
        apiVersion: '67.0',
        orgId: 'org',
        principal: 'user',
        completeness: 'positive-only',
      }
    );
    expect(result.status).to.equal('target-present');
    expect(result.boundReferences).to.deep.equal([
      'CustomObject:User',
      'CustomField:User.ProfileId',
      'CustomObject:Profile',
      'CustomField:Profile.Name',
    ]);
  });

  for (const inventory of [
    { ...empty, done: false },
    { ...empty, sobjectType: 'Account' },
    { ...empty, listviews: [{ id, developerName: 'AdminUsers' }] },
  ])
    it(`does not replace REST evidence: ${JSON.stringify(inventory)}`, async () => {
      const result = await readTargetListViewInventory(
        'User',
        async () => inventory,
        async () => {
          throw new Error('Unexpected fallback');
        }
      );
      expect(result).to.equal(inventory);
    });

  for (const result of [
    { done: false, records: [record] },
    { done: true, records: [{ ...record, SobjectType: 'Account' }] },
  ])
    it('does not trust incomplete or wrong-owner SOQL results', async () => {
      expect(
        await readTargetListViewInventory(
          'User',
          async () => empty,
          async () => result
        )
      ).to.deep.equal({ ...empty, done: false });
    });
  it('preserves duplicate identities so the snapshot rejects ambiguity', async () => {
    const inventory = await readTargetListViewInventory(
      'User',
      async () => empty,
      async () => ({ done: true, records: [record, record] })
    );
    const lookup = createTargetListViewSnapshotLookup({
      list: async () => inventory,
      metadata: async () => {
        throw new Error('Unexpected metadata read');
      },
      describe: async () => {
        throw new Error('Unexpected describe');
      },
    });
    expect(await lookup('User.AdminUsers')).to.equal(undefined);
  });
  it('rejects unsafe owner names before requesting anything', async () => {
    let failure: unknown;
    try {
      await readTargetListViewInventory(
        "User' OR Name != ''",
        async () => {
          throw new Error('Unexpected REST call');
        },
        async () => {
          throw new Error('Unexpected query');
        }
      );
    } catch (error) {
      failure = error;
    }
    expect(failure).to.be.instanceOf(Error).with.property('message', 'Invalid list view owner');
  });
});
