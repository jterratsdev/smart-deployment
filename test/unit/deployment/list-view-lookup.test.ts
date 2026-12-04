import { expect } from 'chai';
import { describe, it } from 'mocha';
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
