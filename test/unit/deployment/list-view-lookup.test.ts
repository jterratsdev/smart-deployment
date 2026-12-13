import { expect } from 'chai';
import { describe, it } from 'mocha';
import { listViewColumnReference } from '../../../src/dependencies/list-view-column-reference.js';
import { createTargetListViewColumnObserver } from '../../../src/deployment/target-list-view-column-observer.js';
import {
  createTargetListViewLookup,
  type TargetListViewClient,
} from '../../../src/deployment/target-list-view-lookup.js';

describe('Target ListView lookup', () => {
  const id = '00B000000000001AAA';
  function fixture() {
    const inventory = { done: true, sobjectType: 'Account', listviews: [{ id, developerName: 'All' }] };
    const metadata = { fullName: 'Account.All', columns: ['ACCOUNT.PHONE1', 'ACCOUNT.NAME'] };
    const runtime = {
      id: id.slice(0, 15),
      sobjectType: 'Account',
      columns: [
        { hidden: false, fieldNameOrPath: 'Phone' },
        { hidden: true, fieldNameOrPath: 'Id' },
        { hidden: false, fieldNameOrPath: 'Name' },
      ],
    };
    const calls = { list: 0, metadata: 0, describe: 0 };
    const client: TargetListViewClient = {
      list: async () => {
        calls.list++;
        return inventory;
      },
      metadata: async () => {
        calls.metadata++;
        return structuredClone(metadata);
      },
      describe: async () => {
        calls.describe++;
        return runtime;
      },
    };
    return { inventory, metadata, runtime, calls, client };
  }

  it('verifies identity, keeps display order, excludes hidden columns and shares repeated requests', async () => {
    const f = fixture();
    const lookup = createTargetListViewLookup(f.client);
    const [first, second] = await Promise.all([lookup('Account.All'), lookup('Account.All')]);
    expect(first).to.deep.equal({
      fullName: 'Account.All',
      owner: 'Account',
      columns: ['ACCOUNT.PHONE1', 'ACCOUNT.NAME'],
      fields: ['Phone', 'Name'],
    });
    expect(second).to.deep.equal(first);
    expect(f.calls).to.deep.equal({ list: 1, metadata: 2, describe: 1 });
  });

  it('verifies only the leading name of a filtered custom view and retains independent field guards', async () => {
    const f = fixture();
    f.inventory.sobjectType = f.runtime.sobjectType = 'Audit__c';
    f.metadata.fullName = 'Audit__c.All';
    f.metadata.columns = ['NAME', 'Time__c', 'Action__c'];
    f.runtime.columns = ['Name', 'Action__c'].map((fieldNameOrPath) => ({ hidden: false, fieldNameOrPath }));
    const observe = async (index: number, nameField = true) =>
      createTargetListViewColumnObserver(
        async () => ({ name: 'Audit__c', fields: [{ name: 'Name', nameField }, { name: 'Action__c' }] }),
        createTargetListViewLookup(f.client)
      )(listViewColumnReference(f.metadata.fullName, f.metadata.columns, index), {
        resolver: 'test',
        source: 'test',
        observedAt: '2026-12-13T00:00:00Z',
        apiVersion: '67.0',
        orgId: 'org',
        principal: 'user',
        completeness: 'positive-only',
      });
    expect((await observe(0)).boundReferences).to.deep.equal(['CustomObject:Audit__c', 'CustomField:Audit__c.Name']);
    expect((await observe(0, false)).status).to.equal('target-unknown');
    expect((await observe(1)).status).to.equal('target-unknown');
    f.runtime.columns.reverse();
    expect((await observe(0)).status).to.equal('target-unknown');
    f.runtime.columns.reverse();
    f.metadata.columns[1] = 'OTHER';
    expect((await observe(0)).status).to.equal('target-unknown');
  });

  const invalid: Array<[string, (f: ReturnType<typeof fixture>) => void]> = [
    [
      'incomplete inventory',
      (f) => {
        Object.assign(f.inventory, { done: false });
      },
    ],
    [
      'wrong inventory object',
      (f) => {
        Object.assign(f.inventory, { sobjectType: 'Lead' });
      },
    ],
    [
      'duplicate identity',
      (f) => {
        f.inventory.listviews.push({ id, developerName: 'All' });
      },
    ],
    [
      'unobserved view',
      (f) => {
        f.inventory.listviews.splice(0);
      },
    ],
    [
      'invalid native id',
      (f) => {
        Object.assign(f.inventory.listviews[0], { id: '../bad' });
      },
    ],
    [
      'wrong metadata identity',
      (f) => {
        Object.assign(f.metadata, { fullName: 'Account.Other' });
      },
    ],
    [
      'wrong REST identity',
      (f) => {
        Object.assign(f.runtime, { id: '00B000000000002' });
      },
    ],
    [
      'wrong REST object',
      (f) => {
        Object.assign(f.runtime, { sobjectType: 'Lead' });
      },
    ],
    [
      'default columns',
      (f) => {
        f.metadata.columns.splice(0);
      },
    ],
    [
      'permission-filtered columns',
      (f) => {
        f.runtime.columns.pop();
      },
    ],
    [
      'empty alias',
      (f) => {
        f.metadata.columns.splice(0, 1, '');
      },
    ],
  ];
  for (const [name, change] of invalid) {
    it(`does not bind ${name}`, async () => {
      const f = fixture();
      change(f);
      expect(await createTargetListViewLookup(f.client)('Account.All')).to.equal(undefined);
    });
  }

  it('rejects metadata changed during the cross-resource read', async () => {
    const f = fixture();
    f.client.describe = async () => {
      f.metadata.columns.reverse();
      return f.runtime;
    };
    expect(await createTargetListViewLookup(f.client)('Account.All')).to.equal(undefined);
  });

  it('does not issue requests for malformed identities', async () => {
    const f = fixture();
    expect(await createTargetListViewLookup(f.client)('../Account')).to.equal(undefined);
    expect(f.calls).to.deep.equal({ list: 0, metadata: 0, describe: 0 });
  });

  it('rejects a filter change during a shared native snapshot read', async () => {
    const f = fixture();
    let value = 'THIS_WEEK';
    f.client.metadata = async () => ({
      ...f.metadata,
      filterScope: 'Everything',
      filters: [{ field: 'ACCOUNT.CREATED_DATE', operation: 'equals', value }],
    });
    f.client.describe = async () => {
      value = 'LAST_WEEK';
      return f.runtime;
    };
    expect(await createTargetListViewLookup(f.client)('Account.All')).to.equal(undefined);
  });
});
