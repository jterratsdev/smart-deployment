import { listViewColumnsDigest, parseListViewColumnReference } from '../dependencies/list-view-column-reference.js';
import type { ReferenceEvidence, ReferenceResolution } from '../types/reference-resolution.js';
import type { TargetDescribe } from './target-object-schema.js';
import type { TargetListViewLookup } from './target-list-view-lookup.js';
import { bindSchemaFieldPath } from './target-schema-field-path.js';
import { bindListViewOwnerColumn } from './target-list-view-owner-column.js';

export function createTargetListViewColumnObserver(describe: TargetDescribe, lookup?: TargetListViewLookup) {
  return async (reference: string, evidence: ReferenceEvidence): Promise<ReferenceResolution> => {
    const unknown: ReferenceResolution = {
      reference,
      evidence,
      status: 'target-unknown',
      reason: 'List view column identity, configuration or schema was not verified.',
    };
    const query = parseListViewColumnReference(reference);
    if (!query || !lookup) return unknown;
    const view = await lookup(query.fullName);
    if (
      !view ||
      view.fullName !== query.fullName ||
      view.owner !== query.owner ||
      (!view.nameOnly && view.columns.length !== view.fields.length)
    )
      return unknown;
    if (listViewColumnsDigest(view.columns) !== query.digest || view.columns[query.index] !== query.alias)
      return unknown;
    const field = view.fields[query.index];
    if (!field) return unknown;
    if (view.nameOnly) {
      if (query.index !== 0 || query.alias !== 'NAME' || field !== 'Name') return unknown;
      const schema = await describe(view.owner);
      if (schema?.name !== view.owner || !schema.fields.some((item) => item.name === field && item.nameField === true))
        return unknown;
    }
    const binding =
      field === 'Owner.NameOrAlias'
        ? await bindListViewOwnerColumn(view.owner, describe)
        : await bindSchemaFieldPath(view.owner, field, describe);
    if (binding.status !== 'target-present') return { ...unknown, status: binding.status };
    return {
      reference,
      evidence,
      ...binding,
      reason:
        'Column binds through matching list-view metadata and native describe; concrete schema and local definitions remain prerequisites.',
    };
  };
}
