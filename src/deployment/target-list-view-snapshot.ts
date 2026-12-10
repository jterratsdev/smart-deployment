import type { ListViewFilterMetadata } from '../dependencies/list-view-filter-reference.js';

export type ListViewMetadata = ListViewFilterMetadata & { fullName?: string; columns?: string[] | string };
export type ListViewInventory = {
  done: boolean;
  sobjectType: string;
  listviews: Array<{ id: string; developerName: string }>;
};
export type ListViewPredicate = { field: string; operator: string; values: string[] };
export type ListViewCondition = ListViewPredicate | { conjunction: 'and' | 'or'; conditions: ListViewCondition[] };
export type ListViewDescription = {
  id: string;
  sobjectType: string;
  columns: Array<{ hidden: boolean; fieldNameOrPath: string }>;
  whereCondition?: ListViewCondition;
};
export type TargetListViewClient = {
  list(owner: string): Promise<ListViewInventory>;
  metadata(fullName: string): Promise<ListViewMetadata>;
  describe(owner: string, id: string): Promise<ListViewDescription>;
};
export type TargetListViewSnapshot = {
  fullName: string;
  owner: string;
  metadata: ListViewMetadata;
  runtime: ListViewDescription;
};
export type TargetListViewSnapshotLookup = (fullName: string) => Promise<TargetListViewSnapshot | undefined>;

/** One identity-bound, stable snapshot shared by column and filter observers. */
export function createTargetListViewSnapshotLookup(client: TargetListViewClient): TargetListViewSnapshotLookup {
  const inventories = new Map<string, Promise<ListViewInventory>>();
  const views = new Map<string, ReturnType<TargetListViewSnapshotLookup>>();
  return (fullName) => {
    if (!views.has(fullName)) views.set(fullName, lookup(fullName, client, inventories));
    return views.get(fullName)!;
  };
}

async function lookup(
  fullName: string,
  client: TargetListViewClient,
  inventories: Map<string, Promise<ListViewInventory>>
): ReturnType<TargetListViewSnapshotLookup> {
  const match = /^([A-Za-z]\w*)\.([A-Za-z]\w*)$/.exec(fullName);
  if (!match) return undefined;
  const [, owner, name] = match;
  if (!inventories.has(owner)) inventories.set(owner, client.list(owner));
  const inventory = await inventories.get(owner)!;
  if (!inventory.done || inventory.sobjectType !== owner) return undefined;
  const matches = inventory.listviews.filter((view) => view.developerName === name);
  if (matches.length !== 1 || !/^00B[A-Za-z0-9]{12}(?:[A-Za-z0-9]{3})?$/.test(matches[0].id)) return undefined;
  const id = matches[0].id;
  const before = await client.metadata(fullName);
  const runtime = await client.describe(owner, id);
  const after = await client.metadata(fullName);
  if (before.fullName !== fullName || after.fullName !== fullName || runtime.sobjectType !== owner) return undefined;
  if (runtime.id !== id && runtime.id !== id.slice(0, 15)) return undefined;
  if (JSON.stringify(before) !== JSON.stringify(after)) return undefined;
  return { fullName, owner, metadata: before, runtime };
}
