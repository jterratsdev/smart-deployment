import type { ListViewInventory } from './target-list-view-snapshot.js';

type InventoryQueryResult = {
  done: boolean;
  records: Array<{ Id: string; DeveloperName: string; SobjectType: string }>;
};

/** Some setup objects expose views through SOQL but return an empty REST inventory. */
export async function readTargetListViewInventory(
  owner: string,
  list: (owner: string) => Promise<ListViewInventory>,
  query: (soql: string) => Promise<InventoryQueryResult>
): Promise<ListViewInventory> {
  if (!/^[A-Za-z]\w*$/.test(owner)) throw new Error('Invalid list view owner');
  const inventory = await list(owner);
  if (!inventory.done || inventory.sobjectType !== owner || inventory.listviews.length) return inventory;
  const result = await query(`SELECT Id, DeveloperName, SobjectType FROM ListView WHERE SobjectType = '${owner}'`);
  if (!result.done || result.records.some((record) => record.SobjectType !== owner))
    return { done: false, sobjectType: owner, listviews: [] };
  return {
    done: true,
    sobjectType: owner,
    listviews: result.records.map((record) => ({ id: record.Id, developerName: record.DeveloperName })),
  };
}
