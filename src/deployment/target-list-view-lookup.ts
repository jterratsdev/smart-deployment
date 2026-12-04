import { listViewColumnsDigest } from '../dependencies/list-view-column-reference.js';

export type TargetListView = { fullName: string; owner: string; columns: string[]; fields: string[] };
export type TargetListViewLookup = (fullName: string) => Promise<TargetListView | undefined>;
type ListViewMetadata = { fullName?: string; columns?: string[] | string };
type ListViewInventory = {
  done: boolean;
  sobjectType: string;
  listviews: Array<{ id: string; developerName: string }>;
};
type ListViewDescription = {
  id: string;
  sobjectType: string;
  columns: Array<{ hidden: boolean; fieldNameOrPath: string }>;
};
export type TargetListViewClient = {
  list(owner: string): Promise<ListViewInventory>;
  metadata(fullName: string): Promise<ListViewMetadata>;
  describe(owner: string, id: string): Promise<ListViewDescription>;
};

function columns(metadata: ListViewMetadata): string[] {
  return metadata.columns === undefined ? [] : Array.isArray(metadata.columns) ? metadata.columns : [metadata.columns];
}

/** Correlate explicit ordered columns only; default columns and permission-filtered lists are not evidence. */
export function createTargetListViewLookup(client: TargetListViewClient): TargetListViewLookup {
  const inventories = new Map<string, Promise<ListViewInventory>>();
  const views = new Map<string, ReturnType<TargetListViewLookup>>();
  return (fullName) => {
    if (!views.has(fullName)) views.set(fullName, lookup(fullName, client, inventories));
    return views.get(fullName)!;
  };
}

async function lookup(
  fullName: string,
  client: TargetListViewClient,
  inventories: Map<string, Promise<ListViewInventory>>
): ReturnType<TargetListViewLookup> {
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
  return correlate({ fullName, owner, id }, before, after, runtime);
}

function correlate(
  identity: { fullName: string; owner: string; id: string },
  before: ListViewMetadata,
  after: ListViewMetadata,
  runtime: ListViewDescription
): TargetListView | undefined {
  const { fullName, owner, id } = identity;
  if (before.fullName !== fullName || after.fullName !== fullName || runtime.sobjectType !== owner) return undefined;
  if (runtime.id !== id && runtime.id !== id.slice(0, 15)) return undefined;
  const aliases = columns(before);
  if (!aliases.length || aliases.some((alias) => typeof alias !== 'string' || !alias.trim())) return undefined;
  if (listViewColumnsDigest(aliases) !== listViewColumnsDigest(columns(after))) return undefined;
  if (!Array.isArray(runtime.columns) || runtime.columns.some((column) => typeof column.hidden !== 'boolean'))
    return undefined;
  const visible = runtime.columns.filter((column) => !column.hidden);
  if (visible.length !== aliases.length || visible.some((column) => typeof column.fieldNameOrPath !== 'string'))
    return undefined;
  return { fullName, owner, columns: aliases, fields: visible.map((column) => column.fieldNameOrPath) };
}
