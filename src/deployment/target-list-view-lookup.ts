import {
  createTargetListViewSnapshotLookup,
  type TargetListViewClient,
  type TargetListViewSnapshotLookup,
} from './target-list-view-snapshot.js';

export type { TargetListViewClient } from './target-list-view-snapshot.js';
export type TargetListView = { fullName: string; owner: string; columns: string[]; fields: string[] };
export type TargetListViewLookup = (fullName: string) => Promise<TargetListView | undefined>;

export function createTargetListViewLookup(client: TargetListViewClient): TargetListViewLookup {
  return createTargetListViewColumnLookup(createTargetListViewSnapshotLookup(client));
}

/** Default columns and permission-filtered lists are not explicit column evidence. */
export function createTargetListViewColumnLookup(snapshot: TargetListViewSnapshotLookup): TargetListViewLookup {
  return async (fullName) => {
    const view = await snapshot(fullName);
    if (!view) return undefined;
    const raw = view.metadata.columns;
    const aliases = raw === undefined ? [] : Array.isArray(raw) ? raw : [raw];
    if (!aliases.length || aliases.some((alias) => typeof alias !== 'string' || !alias.trim())) return undefined;
    if (
      !Array.isArray(view.runtime.columns) ||
      view.runtime.columns.some((column) => typeof column.hidden !== 'boolean')
    )
      return undefined;
    const visible = view.runtime.columns.filter((column) => !column.hidden);
    if (visible.length !== aliases.length || visible.some((column) => typeof column.fieldNameOrPath !== 'string'))
      return undefined;
    return { fullName, owner: view.owner, columns: aliases, fields: visible.map((column) => column.fieldNameOrPath) };
  };
}
