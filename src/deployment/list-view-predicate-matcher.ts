import type { ListViewFilter } from '../dependencies/list-view-filter-reference.js';
import type { ListViewCondition, ListViewPredicate } from './target-list-view-snapshot.js';
import type { ListViewValueBinding } from './list-view-value-bindings.js';
import { matchListViewValueSet } from './list-view-value-set-matcher.js';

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
const booleanLiterals = new Map([
  ['1', 'true'],
  ['0', 'false'],
  ['true', 'true'],
  ['false', 'false'],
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

function matches(
  filter: ListViewFilter,
  predicate: ListViewPredicate,
  booleanFields: ReadonlySet<string>,
  values: readonly ListViewValueBinding[]
): boolean {
  const value = filter.value;
  if (
    !value ||
    /[,\\'%]/.test(value) ||
    predicate.values.length !== 1 ||
    predicate.operator !== operators.get(filter.operation)
  )
    return false;
  if (
    ['equals', 'notEqual'].includes(filter.operation) &&
    values.some(
      (binding) =>
        binding.alias === filter.field &&
        binding.field === predicate.field &&
        binding.sourceValue === value &&
        binding.predicateValue === predicate.values[0]
    )
  )
    return true;
  if (booleanFields.has(predicate.field)) {
    const literal = booleanLiterals.get(value);
    return (
      ['equals', 'notEqual'].includes(filter.operation) && literal !== undefined && predicate.values[0] === literal
    );
  }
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
  where: ListViewCondition | undefined,
  booleanFields: ReadonlySet<string> = new Set(),
  values: readonly ListViewValueBinding[] = []
):
  | { status: 'matched'; field: string }
  | { status: 'matched-group'; fields: string[] }
  | { status: 'target-unknown' | 'ambiguous' } {
  const conditions = predicates(where);
  if (!conditions || !filters[index]) return { status: 'target-unknown' };
  if (filters[index].value?.includes(',')) return matchListViewValueSet(filters, index, where!);
  const candidates = conditions.filter((condition) => matches(filters[index], condition, booleanFields, values));
  if (!candidates.length) return { status: 'target-unknown' };
  if (isCompleteBooleanGroup(filters, candidates, booleanFields, values))
    return { status: 'matched-group', fields: candidates.map((candidate) => candidate.field) };
  if (
    candidates.length !== 1 ||
    filters.filter((filter) => matches(filter, candidates[0], booleanFields, values)).length !== 1
  )
    return { status: 'ambiguous' };
  return { status: 'matched', field: candidates[0].field };
}

/** Retain the whole group: identical literals cannot establish individual alias identity. */
function isCompleteBooleanGroup(
  filters: readonly ListViewFilter[],
  candidates: ListViewPredicate[],
  booleanFields: ReadonlySet<string>,
  values: readonly ListViewValueBinding[]
): boolean {
  if (candidates.length < 2 || new Set(candidates.map((candidate) => candidate.field)).size !== candidates.length)
    return false;
  if (!candidates.every((candidate) => booleanFields.has(candidate.field))) return false;
  const group = filters.filter((filter) => matches(filter, candidates[0], booleanFields, values));
  return (
    group.length === candidates.length &&
    candidates.every(
      (candidate) =>
        group.every((filter) => matches(filter, candidate, booleanFields, values)) &&
        filters.filter((filter) => matches(filter, candidate, booleanFields, values)).length === group.length
    )
  );
}
