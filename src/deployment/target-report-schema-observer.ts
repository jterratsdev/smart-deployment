import type { ReferenceEvidence, ReferenceResolution } from '../types/reference-resolution.js';
import type { TargetDescribe } from './target-object-schema.js';
import { bindReportFieldPath, type ReportFieldBinding } from './target-report-field-path.js';
import { bindReportTable } from './target-report-relationship.js';
import { matchesReportJoins } from './target-report-projection.js';
import { bindComputedReportColumn } from './target-report-computed-column.js';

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
type TargetReportColumn = {
  dataType?: string;
  isCustom?: boolean;
  entityColumnName?: string;
  fullyQualifiedName?: string;
  isLookup?: boolean;
  lookupParentEntity?: string;
};
export type TargetReportSchemaDescribe = (name: string) => Promise<TargetReportSchemaDescription>;
const GENERATED_REPORT_TYPE = /^CustomEntity\$([A-Za-z][\w]*__c)(?:@\1\.([A-Za-z][\w]*__c))?$/;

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
    if (!/^[A-Za-z][\w]*$/.test(name) && !GENERATED_REPORT_TYPE.test(name)) return unknown;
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
    const root = await bindGeneratedReportSchema(name, schema, describeObject);
    if (root.status !== 'target-present') return { ...unknown, status: root.status };
    const rootReferences = root.boundReferences;
    const source = `/services/data/v${evidence.apiVersion}/analytics/reportTypes/${encodeURIComponent(name)}`;
    const schemaEvidence = {
      ...evidence,
      source: [
        source,
        ...root.owners.map((owner) => `/services/data/v${evidence.apiVersion}/sobjects/${owner}/describe`),
      ].join('; '),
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
      ...(rootReferences.length ? { boundReferences: rootReferences } : {}),
      evidence: schemaEvidence,
    };
  };
}

async function bindGeneratedReportSchema(
  name: string,
  schema: TargetReportSchemaDescription,
  describe?: TargetDescribe
): Promise<ReportFieldBinding> {
  const generated = GENERATED_REPORT_TYPE.exec(name);
  if (!generated) return { status: 'target-present', boundReferences: [], owners: [] };
  if (!describe) return { status: 'target-unknown' };
  const identity = `${generated[1]}.Id`;
  const path = verifiedRootFieldPath({ entityColumnName: identity, isLookup: false }, schema);
  const root = await bindReportFieldPath(path, identity, describe);
  if (root.status !== 'target-present' || !generated[2]) return root;
  const joinPath = `${generated[1]}.${generated[2]}.Id`;
  const join = await bindReportFieldPath(joinPath, joinPath, describe);
  return join.status === 'target-present'
    ? { ...join, boundReferences: [...new Set([...root.boundReferences, ...join.boundReferences])] }
    : join;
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
  const columns = schema.reportTypeMetadata!.categories!.flatMap((category) => Object.entries(category.columns));
  const exact = columns.filter(([name]) => name === columnKey);
  const matches = exact.length ? exact : await lookupDisplayColumns(columnKey, columns, describe);
  if (matches.length !== 1) return { ...unknown, status: matches.length > 1 ? 'ambiguous' : 'target-unknown' };
  const column = matches[0][1];
  const path = column.fullyQualifiedName ?? verifiedRootFieldPath(column, schema);
  const fieldBinding = await bindReportFieldPath(path, column.entityColumnName, describe);
  const binding =
    fieldBinding.status === 'target-unknown'
      ? await bindComputedReportColumn(columnKey, schema, describe)
      : fieldBinding;
  if (binding.status !== 'target-present') return { ...unknown, status: binding.status };
  return {
    reference,
    status: 'target-present',
    boundReferences: [...new Set([...table.boundReferences, ...binding.boundReferences])],
    reason: 'Analytics column and concrete schema prerequisites verified; local definitions remain prerequisites.',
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

async function lookupDisplayColumns(
  key: string,
  columns: Array<[string, TargetReportColumn]>,
  describe: TargetDescribe
): Promise<Array<[string, TargetReportColumn]>> {
  const path = /^([A-Za-z][\w]*)\.([A-Za-z][\w]*)$/.exec(key);
  if (!path) return [];
  const owner = await describe(path[1]);
  if (owner?.name !== path[1]) return [];
  const links = owner.fields.filter((field) => field.relationshipName === path[2]);
  if (links.length !== 1 || links[0].referenceTo?.length !== 1) return [];
  const targetName = links[0].referenceTo[0];
  const target = await describe(targetName);
  if (target?.name !== targetName) return [];
  const names = target.fields.filter((field) => field.nameField === true);
  if (names.length !== 1) return [];
  const displayKey = `${key}.${names[0].name}`;
  return columns.filter(
    ([name, column]) =>
      name === displayKey &&
      column.fullyQualifiedName === displayKey &&
      column.isLookup === true &&
      column.lookupParentEntity === targetName &&
      column.entityColumnName === `${targetName}.${names[0].name}`
  );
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
