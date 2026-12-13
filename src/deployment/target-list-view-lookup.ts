import {
  createTargetListViewSnapshotLookup,
  type TargetListViewClient,
  type TargetListViewSnapshotLookup,
} from './target-list-view-snapshot.js';

export type { TargetListViewClient } from './target-list-view-snapshot.js';
export type TargetListView = {
  fullName: string;
  owner: string;
  columns: string[];
  fields: string[];
  nameOnly?: boolean;
};
export type TargetListViewLookup = (fullName: string) => Promise<TargetListView | undefined>;

export function createTargetListViewLookup(client: TargetListViewClient): TargetListViewLookup {
  return createTargetListViewColumnLookup(createTargetListViewSnapshotLookup(client));
}

/** A filtered view cannot establish positional bindings for later columns. */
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
    const fields = visible.map((column) => column.fieldNameOrPath);
    if (fields.some((field) => typeof field !== 'string' || !field)) return undefined;
    if (fields.length === aliases.length) return { fullName, owner: view.owner, columns: aliases, fields };
    if (!view.owner.endsWith('__c') || fields.length >= aliases.length || aliases[0] !== 'NAME' || fields[0] !== 'Name')
      return undefined;
    // Custom columns already have their own explicit CustomField dependencies.
    if (!aliases.slice(1).every((alias) => /^[A-Za-z]\w*__c$/.test(alias))) return undefined;
    if (new Set(aliases).size !== aliases.length) return undefined;
    let cursor = 0;
    for (const field of fields.slice(1)) {
      cursor = aliases.indexOf(field, cursor + 1);
      if (cursor < 0) return undefined;
    }
    return { fullName, owner: view.owner, columns: aliases, fields: ['Name'], nameOnly: true };
  };
}
