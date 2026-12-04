import { createHash } from 'node:crypto';

export type ListViewFilter = { field: string; operation: string; value?: string };
export type ListViewFilterConfig = { scope: string; logic: string; filters: ListViewFilter[] };
export type ListViewFilterMetadata = {
  filterScope?: string;
  booleanFilter?: string;
  filters?: Partial<ListViewFilter> | Array<Partial<ListViewFilter>>;
};

export function listViewFilterConfig(metadata: ListViewFilterMetadata): ListViewFilterConfig | undefined {
  if (typeof metadata.filterScope !== 'string' || !metadata.filterScope.trim()) return undefined;
  if (metadata.booleanFilter !== undefined && typeof metadata.booleanFilter !== 'string') return undefined;
  const filters =
    metadata.filters === undefined ? [] : Array.isArray(metadata.filters) ? metadata.filters : [metadata.filters];
  if (
    filters.some(
      (filter) =>
        typeof filter.field !== 'string' ||
        !filter.field.trim() ||
        typeof filter.operation !== 'string' ||
        !filter.operation.trim() ||
        (filter.value !== undefined && typeof filter.value !== 'string')
    )
  )
    return undefined;
  return {
    scope: metadata.filterScope,
    logic: metadata.booleanFilter ?? '',
    filters: filters.map((filter) => ({
      field: filter.field!,
      operation: filter.operation!,
      ...(filter.value === undefined ? {} : { value: filter.value }),
    })),
  };
}

export function listViewFilterDigest(config: ListViewFilterConfig): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        config.scope,
        config.logic,
        config.filters.map((filter) => [filter.field, filter.operation, filter.value ?? null]),
      ])
    )
    .digest('hex');
}

export function listViewFilterReference(fullName: string, config: ListViewFilterConfig, index: number): string {
  return `ListViewFilter:${fullName}:${index}:${encodeURIComponent(config.filters[index].field)}:${listViewFilterDigest(
    config
  )}`;
}

export function parseListViewFilterReference(
  reference: string
): { fullName: string; owner: string; index: number; alias: string; digest: string } | undefined {
  const match = /^ListViewFilter:([A-Za-z]\w*)\.([A-Za-z]\w*):(0|[1-9]\d*):([^:]+):([a-f0-9]{64})$/.exec(reference);
  if (!match || !Number.isSafeInteger(Number(match[3]))) return undefined;
  try {
    return {
      fullName: `${match[1]}.${match[2]}`,
      owner: match[1],
      index: Number(match[3]),
      alias: decodeURIComponent(match[4]),
      digest: match[5],
    };
  } catch {
    return undefined;
  }
}
