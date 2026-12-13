import {
  type ListViewFilterConfig,
  listViewFilterConfig,
  listViewFilterDigest,
  parseListViewFilterReference,
} from '../dependencies/list-view-filter-reference.js';
import type { ReferenceEvidence, ReferenceResolution } from '../types/reference-resolution.js';
import type { ListViewMetadata } from './target-list-view-snapshot.js';
import type { TargetDescribe } from './target-object-schema.js';
import type { TargetReportSchemaDescribe, TargetReportSchemaDescription } from './target-report-schema-observer.js';
import { bindComputedReportColumn } from './target-report-computed-column.js';
import { bindReportFieldPath } from './target-report-field-path.js';

export type ListViewMetadataReader = (name: string) => Promise<ListViewMetadata>;

async function prerequisites(
  schema: TargetReportSchemaDescription,
  describe: TargetDescribe,
  closed: boolean
): Promise<string[] | undefined> {
  const kind = await bindComputedReportColumn('TASK', schema, describe);
  if (kind.status !== 'target-present') return undefined;
  const columns = schema.reportTypeMetadata?.categories?.map((c) => c.columns) ?? [];
  const dates = columns.flatMap((c) => (c.DUE_DATE ? [c.DUE_DATE] : []));
  const date = dates[0];
  if (
    dates.length !== 1 ||
    date.dataType !== 'date' ||
    date.isCustom !== false ||
    date.isLookup !== false ||
    date.entityColumnName !== 'Activity.ActivityDate' ||
    date.fullyQualifiedName !== date.entityColumnName
  )
    return undefined;
  const dateBinding = await bindReportFieldPath(date.fullyQualifiedName, date.entityColumnName, describe);
  if (dateBinding.status !== 'target-present') return undefined;
  const refs = [...kind.boundReferences, ...dateBinding.boundReferences];
  if (!(await hasActivityDates(describe))) return undefined;
  if (closed) {
    const flags = columns.flatMap((c) => (c.CLOSED ? [c.CLOSED] : []));
    if (
      flags.length !== 1 ||
      flags[0].dataType !== 'boolean' ||
      flags[0].isCustom !== false ||
      flags[0].isLookup !== false
    )
      return undefined;
    const task = await describe('Task');
    for (const [field, type] of [
      ['Status', 'picklist'],
      ['IsClosed', 'boolean'],
    ]) {
      const fields = task?.fields.filter((f) => f.name === field);
      if (task?.name !== 'Task' || fields?.length !== 1 || fields[0].type !== type) return undefined;
      refs.push('CustomField:Task.' + field);
    }
  }
  return [...new Set(refs)];
}

async function hasActivityDates(describe: TargetDescribe): Promise<boolean> {
  const owners = ['Task', 'Event'];
  const objects = await Promise.all(owners.map((owner) => describe(owner)));
  return objects.every(
    (object, index) =>
      object?.name === owners[index] && object.fields.some((f) => f.name === 'ActivityDate' && f.type === 'date')
  );
}

// Activity has no REST list-view describe. Verify the complete standard filter set as a unit.
export function createActivityFilterObserver(
  describe: TargetDescribe,
  read?: ListViewMetadataReader,
  report?: TargetReportSchemaDescribe
): (reference: string, evidence: ReferenceEvidence) => Promise<ReferenceResolution> {
  const cache = new Map<string, ReturnType<typeof verify>>();
  async function verify(name: string): Promise<{ config: ListViewFilterConfig; refs: string[] } | undefined> {
    if (!read || !report) return undefined;
    const before = await read(name);
    const config = listViewFilterConfig(before);
    if (before.fullName !== name || !config || config.scope !== 'Mine' || config.logic) return undefined;
    const filters = config.filters.map((f) => [f.field, f.operation, f.value].join(':'));
    const task = filters[0] === 'ACTIVITY.TASK:equals:1';
    const expected = task
      ? ['ACTIVITY.TASK:equals:1', 'TASK.CLOSED:equals:0', 'TASK.DUE_DATE:lessThan:TOMORROW']
      : ['ACTIVITY.TASK:equals:0', 'TASK.DUE_DATE:greaterThan:YESTERDAY'];
    if (filters.length !== expected.length || filters.some((f, i) => f !== expected[i])) return undefined;
    const refs = await prerequisites(await report('Activity'), describe, task);
    if (!refs || JSON.stringify(before) !== JSON.stringify(await read(name))) return undefined;
    return { config, refs };
  }
  return async (reference: string, evidence: ReferenceEvidence): Promise<ReferenceResolution> => {
    const query = parseListViewFilterReference(reference);
    const unknown: ReferenceResolution = {
      reference,
      evidence,
      status: 'target-unknown',
      reason: 'Activity filter configuration or concrete task and event fields were not verified.',
    };
    if (query?.owner !== 'Activity') return unknown;
    if (!cache.has(query.fullName)) cache.set(query.fullName, verify(query.fullName));
    const verified = await cache.get(query.fullName);
    if (
      !verified ||
      listViewFilterDigest(verified.config) !== query.digest ||
      verified.config.filters[query.index]?.field !== query.alias
    )
      return unknown;
    return {
      reference,
      evidence: { ...evidence, source: 'MetadataAPI:ListView, Analytics:Activity and Task/Event describe' },
      status: 'target-present',
      boundReferences: verified.refs,
      reason: 'Stable Activity filters retain all verified Task and Event prerequisites.',
    };
  };
}
