import type { ListViewFilter } from '../dependencies/list-view-filter-reference.js';
import type { ListViewCondition, ListViewPredicate } from './target-list-view-snapshot.js';

const operators = new Map([
  ['equals', 'equals'],
  ['notEqual', 'notEquals'],
  ['greaterThan', 'greaterThan'],
  ['lessThan', 'lessThan'],
  ['greaterOrEqual', 'greaterThanOrEqualTo'],
  ['lessOrEqual', 'lessThanOrEqualTo'],
  ['contains', 'like'],
  ['notContain', 'notLike'],
  ['startsWith', 'like'],
]);

function predicates(condition: ListViewCondition | undefined): ListViewPredicate[] | undefined {
  if (!condition || typeof condition !== 'object') return undefined;
  if ('conditions' in condition) {
    if (!['and', 'or'].includes(condition.conjunction) || !Array.isArray(condition.conditions)) return undefined;
    const children = condition.conditions.map(predicates);
    return children.some((child) => child === undefined) ? undefined : children.flatMap((child) => child!);
  }
  return typeof condition.field === 'string' &&
    typeof condition.operator === 'string' &&
    Array.isArray(condition.values) &&
    condition.values.every((value) => typeof value === 'string')
    ? [condition]
    : undefined;
}

function matches(filter: ListViewFilter, predicate: ListViewPredicate): boolean {
  const value = filter.value;
  if (
    !value ||
    /[,\\'%]/.test(value) ||
    predicate.values.length !== 1 ||
    predicate.operator !== operators.get(filter.operation)
  )
    return false;
  if (['contains', 'notContain', 'startsWith'].includes(filter.operation)) {
    if (value.includes('_')) return false;
    return predicate.values[0] === `'${filter.operation === 'startsWith' ? '' : '%'}${value}%'`;
  }
  const quoted = `'${value}'`;
  return (
    predicate.values[0] === quoted || (!['true', 'false', 'null'].includes(value) && predicate.values[0] === value)
  );
}

export function matchListViewPredicate(
  filters: readonly ListViewFilter[],
  index: number,
  where: ListViewCondition | undefined
): { status: 'matched'; field: string } | { status: 'target-unknown' | 'ambiguous' } {
  const conditions = predicates(where);
  if (!conditions || !filters[index]) return { status: 'target-unknown' };
  const candidates = conditions.filter((condition) => matches(filters[index], condition));
  if (!candidates.length) return { status: 'target-unknown' };
  if (candidates.length !== 1 || filters.filter((filter) => matches(filter, candidates[0])).length !== 1)
    return { status: 'ambiguous' };
  return { status: 'matched', field: candidates[0].field };
}
