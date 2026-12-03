import type { ReferenceEvidence, ReferenceResolution } from '../types/reference-resolution.js';
import type { TargetDescribe } from './target-object-schema.js';
import { bindReportFieldPath } from './target-report-field-path.js';
import { bindReportTable } from './target-report-relationship.js';
import { matchesReportJoins } from './target-report-projection.js';

export type TargetReportSchemaDescription = {
  attributes?: { reportType?: string };
  reportMetadata?: { reportType?: { type?: string } };
  reportTypeMetadata?: {
    objects?: Array<{ apiName: string }>;
    objectRelationships?: Array<{ primaryEntityField?: string }>;
    apiCustomReportTypeDetail?: {
      apiName: string;
      objects: Array<{ entityApiName: string; joinType: string; foreignKeyField?: string }>;
    };
    categories?: Array<{ columns: Record<string, TargetReportColumn> }>;
  };
};
type TargetReportColumn = { entityColumnName?: string; fullyQualifiedName?: string; isLookup?: boolean };
export type TargetReportSchemaDescribe = (name: string) => Promise<TargetReportSchemaDescription>;

export function createTargetReportSchemaObserver(
  describe?: TargetReportSchemaDescribe,
  describeObject?: TargetDescribe
): (reference: string, evidence: ReferenceEvidence) => Promise<ReferenceResolution> {
  const cache = new Map<string, Promise<TargetReportSchemaDescription | undefined>>();
  return async (reference, evidence) => {
    const unknown: ReferenceResolution = {
      reference,
      status: 'target-unknown',
      evidence,
      reason: 'Report schema identity was not verified; unavailable metadata does not prove absence.',
    };
    const column = /^ReportColumn:([^:]+):(.+)$/.exec(reference);
    const encodedName = /^ReportSchema:([^:]+)$/.exec(reference)?.[1] ?? column?.[1];
    if (!encodedName || !describe) return unknown;
    const name = decodeURIComponent(encodedName);
    if (!/^(?:[A-Za-z][\w]*|CustomEntity\$[A-Za-z][\w]*__c)$/.test(name)) return unknown;
    let request = cache.get(name);
    if (!request) {
      request = describe(name).catch(() => undefined);
      cache.set(name, request);
    }
    const schema = await request;
    if (
      schema?.attributes?.reportType !== name ||
      schema.reportMetadata?.reportType?.type !== name ||
      !Array.isArray(schema.reportTypeMetadata?.categories)
    )
      return unknown;
    const root = /^CustomEntity\$([A-Za-z][\w]*__c)$/.exec(name)?.[1];
    const rootReferences: string[] = [];
    if (root) {
      if (!describeObject) return unknown;
      const identity = `${root}.Id`;
      const path = verifiedRootFieldPath({ entityColumnName: identity, isLookup: false }, schema);
      const binding = await bindReportFieldPath(path, identity, describeObject);
      if (binding.status !== 'target-present') return { ...unknown, status: binding.status };
      rootReferences.push(...binding.boundReferences);
    }
    const source = `/services/data/v${evidence.apiVersion}/analytics/reportTypes/${encodeURIComponent(name)}`;
    const schemaEvidence = {
      ...evidence,
      source: root ? `${source}; /services/data/v${evidence.apiVersion}/sobjects/${root}/describe` : source,
    };
    if (column) {
      if (!describeObject) return unknown;
      const result = await observeColumn(
        reference,
        decodeURIComponent(column[2]),
        schema,
        describeObject,
        schemaEvidence
      );
      return result.status === 'target-present'
        ? { ...result, boundReferences: [...new Set([...rootReferences, ...(result.boundReferences ?? [])])] }
        : result;
    }
    return {
      reference,
      status: 'target-present',
      reason: 'Exact Analytics report schema observed; local ReportType and column prerequisites remain separate.',
      ...(root ? { boundReferences: rootReferences } : {}),
      evidence: schemaEvidence,
    };
  };
}

async function observeColumn(
  reference: string,
  key: string,
  schema: TargetReportSchemaDescription,
  describe: TargetDescribe,
  evidence: ReferenceEvidence
): Promise<ReferenceResolution> {
  const unknown: ReferenceResolution = {
    reference,
    evidence,
    status: 'target-unknown',
    reason: 'Report column has no unique, verified schema field binding.',
  };
  const table = await bindJoinedReportColumn(key, schema, describe);
  if (table.status !== 'target-present') return { ...unknown, status: table.status };
  const columnKey = table.key ?? reportColumnKey(key, schema);
  const matches = schema.reportTypeMetadata!.categories!.flatMap((category) =>
    Object.entries(category.columns).filter(([name]) => name === columnKey)
  );
  if (matches.length !== 1) return { ...unknown, status: matches.length > 1 ? 'ambiguous' : 'target-unknown' };
  const column = matches[0][1];
  const path = column.fullyQualifiedName ?? verifiedRootFieldPath(column, schema);
  const binding = await bindReportFieldPath(path, column.entityColumnName, describe);
  if (binding.status !== 'target-present') return { ...unknown, status: binding.status };
  return {
    reference,
    status: 'target-present',
    boundReferences: [...new Set([...table.boundReferences, ...binding.boundReferences])],
    reason: 'Exact Analytics column and object field path verified; local definitions remain prerequisites.',
    evidence: {
      ...evidence,
      source: [
        evidence.source,
        ...new Set(
          [...table.owners, ...binding.owners].map(
            (owner) => `/services/data/v${evidence.apiVersion}/sobjects/${owner}/describe`
          )
        ),
      ].join('; '),
    },
  };
}

async function bindJoinedReportColumn(
  key: string,
  schema: TargetReportSchemaDescription,
  describe: TargetDescribe
): Promise<
  | { status: 'target-present'; key?: string; boundReferences: string[]; owners: string[] }
  | { status: 'target-unknown' | 'ambiguous' }
> {
  const token = /^([A-Za-z][\w]*(?:\.[A-Za-z][\w]*)+)\$([A-Za-z][\w]*)$/.exec(key);
  if (!token) return { status: 'target-present', boundReferences: [], owners: [] };
  const metadata = schema.reportTypeMetadata;
  const detail = metadata?.apiCustomReportTypeDetail;
  if (!detail || `${detail.apiName}__c` !== schema.attributes?.reportType) return { status: 'target-unknown' };
  const table = await bindReportTable(token[1], describe);
  if (table.status !== 'target-present') return table;
  if (
    !table.owners.every(
      (owner, index) => metadata?.objects?.[index]?.apiName === owner && detail.objects[index]?.entityApiName === owner
    ) ||
    !(await matchesReportJoins(table, detail.objects, describe))
  )
    return { status: 'target-unknown' };
  return {
    status: 'target-present',
    key: `${table.schema.name}.${token[2]}`,
    boundReferences: table.boundReferences,
    owners: table.owners,
  };
}

function verifiedRootFieldPath(column: TargetReportColumn, schema: TargetReportSchemaDescription): string | undefined {
  if (column.isLookup !== false) return undefined;
  const field = /^([A-Za-z][\w]*)\.([A-Za-z][\w]*)$/.exec(column.entityColumnName ?? '');
  const roots = schema.reportTypeMetadata?.objectRelationships;
  if (!field || roots?.length !== 1 || !roots[0].primaryEntityField) return undefined;
  const identities = schema.reportTypeMetadata!.categories!.flatMap((category) =>
    Object.entries(category.columns).filter(([key]) => key === roots[0].primaryEntityField)
  );
  if (identities.length !== 1) return undefined;
  const identity = identities[0][1];
  return identity.entityColumnName === `${field[1]}.Id` && identity.fullyQualifiedName === identity.entityColumnName
    ? column.entityColumnName
    : undefined;
}

function reportColumnKey(key: string, schema: TargetReportSchemaDescription): string {
  const rootColumn = /^([A-Za-z][\w]*)\$([A-Za-z][\w]*(?:\.[A-Za-z][\w]*)*)$/.exec(key);
  const detail = schema.reportTypeMetadata?.apiCustomReportTypeDetail;
  if (
    !rootColumn ||
    !detail ||
    `${detail.apiName}__c` !== schema.attributes?.reportType ||
    detail.objects[0]?.joinType !== 'root' ||
    detail.objects[0].entityApiName !== rootColumn[1]
  )
    return key;
  return `${rootColumn[1]}.${rootColumn[2]}`;
}
