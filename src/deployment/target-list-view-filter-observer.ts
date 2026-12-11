import {
  listViewFilterConfig,
  listViewFilterDigest,
  parseListViewFilterReference,
} from '../dependencies/list-view-filter-reference.js';
import type { ReferenceEvidence, ReferenceResolution } from '../types/reference-resolution.js';
import type { TargetDescribe } from './target-object-schema.js';
import type { TargetListViewSnapshotLookup } from './target-list-view-snapshot.js';
import { matchListViewPredicate } from './list-view-predicate-matcher.js';
import { bindSchemaFieldPath } from './target-schema-field-path.js';
import { listViewValueBindings } from './list-view-value-bindings.js';

export function createTargetListViewFilterObserver(describe: TargetDescribe, snapshot?: TargetListViewSnapshotLookup) {
  return async (reference: string, evidence: ReferenceEvidence): Promise<ReferenceResolution> => {
    const unknown: ReferenceResolution = {
      reference,
      evidence,
      status: 'target-unknown',
      reason: 'List view filter identity, configuration, predicate or schema was not verified.',
    };
    const query = parseListViewFilterReference(reference);
    if (!query || !snapshot) return unknown;
    const view = await snapshot(query.fullName);
    if (
      !view ||
      view.fullName !== query.fullName ||
      view.metadata.fullName !== query.fullName ||
      view.owner !== query.owner ||
      view.runtime.sobjectType !== query.owner
    )
      return unknown;
    const config = listViewFilterConfig(view.metadata);
    if (!config || listViewFilterDigest(config) !== query.digest || config.filters[query.index]?.field !== query.alias)
      return unknown;
    const schema = await describe(query.owner);
    const booleanFields = new Set(
      schema?.name === query.owner
        ? schema.fields.filter((field) => field.type === 'boolean').map((field) => field.name)
        : []
    );
    const predicate = matchListViewPredicate(
      config.filters,
      query.index,
      view.runtime.whereCondition,
      booleanFields,
      schema?.name === query.owner ? listViewValueBindings(schema) : []
    );
    if (predicate.status !== 'matched' && predicate.status !== 'matched-group')
      return { ...unknown, status: predicate.status };
    const fields = predicate.status === 'matched' ? [predicate.field] : predicate.fields;
    const references: string[] = [];
    for (const field of fields) {
      const binding = await bindSchemaFieldPath(query.owner, field, describe);
      if (binding.status !== 'target-present') return { ...unknown, status: binding.status };
      references.push(...binding.boundReferences);
    }
    return {
      reference,
      evidence,
      status: 'target-present',
      boundReferences: [...new Set(references)],
      reason:
        'Filter binds through stable native configuration and a unique predicate or complete boolean group; all concrete schema definitions remain prerequisites.',
    };
  };
}
