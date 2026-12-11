import type { ListViewFilter } from '../dependencies/list-view-filter-reference.js';
import type { ListViewCondition, ListViewPredicate } from './target-list-view-snapshot.js';

function alternatives(filter: ListViewFilter): string[] | undefined {
  if (filter.operation !== 'equals' || !filter.value?.includes(',') || /[\\'%]/.test(filter.value)) return undefined;
  const values = filter.value.split(',');
  if (values.some((value) => !value || value !== value.trim()) || new Set(values).size !== values.length)
    return undefined;
  return values.map((value) => `'${value}'`);
}

function groups(condition: ListViewCondition): ListViewPredicate[][] {
  if (!('conditions' in condition)) return [];
  const children = condition.conditions;
  const isLeafGroup =
    condition.conjunction === 'or' && children.length > 1 && children.every((child) => !('conditions' in child));
  return [...(isLeafGroup ? [children as ListViewPredicate[]] : []), ...children.flatMap(groups)];
}

function matches(filter: ListViewFilter, group: ListViewPredicate[]): boolean {
  const values = alternatives(filter);
  if (!values || values.length !== group.length) return false;
  return (
    group.every(
      (predicate) =>
        predicate.field === group[0].field &&
        predicate.operator === 'equals' &&
        predicate.values.length === 1 &&
        values.includes(predicate.values[0])
    ) && new Set(group.map((predicate) => predicate.values[0])).size === values.length
  );
}

/** A comma-separated equality filter requires its complete native OR group. */
export function matchListViewValueSet(
  filters: readonly ListViewFilter[],
  index: number,
  where: ListViewCondition
): { status: 'matched'; field: string } | { status: 'target-unknown' | 'ambiguous' } {
  const candidates = groups(where).filter((group) => matches(filters[index], group));
  if (!candidates.length) return { status: 'target-unknown' };
  if (candidates.length !== 1 || filters.filter((filter) => matches(filter, candidates[0])).length !== 1)
    return { status: 'ambiguous' };
  return { status: 'matched', field: candidates[0][0].field };
}
