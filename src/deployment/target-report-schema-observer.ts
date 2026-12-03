import type { ReferenceEvidence, ReferenceResolution } from '../types/reference-resolution.js';
import type { TargetDescribe } from './target-object-schema.js';
import { bindReportFieldPath } from './target-report-field-path.js';

export type TargetReportSchemaDescription = {
  attributes?: { reportType?: string };
  reportMetadata?: { reportType?: { type?: string } };
  reportTypeMetadata?: {
    apiCustomReportTypeDetail?: {
      apiName: string;
      objects: Array<{ entityApiName: string; joinType: string }>;
    };
    categories?: Array<{ columns: Record<string, { entityColumnName?: string; fullyQualifiedName?: string }> }>;
  };
};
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
    const column = /^ReportColumn:([A-Za-z][\w]*):(.+)$/.exec(reference);
    const name = /^ReportSchema:([A-Za-z][\w]*)$/.exec(reference)?.[1] ?? column?.[1];
    if (!name || !describe) return unknown;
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
    if (column) {
      if (!describeObject) return unknown;
      return observeColumn(reference, decodeURIComponent(column[2]), schema, describeObject, {
        ...evidence,
        source: `/services/data/v${evidence.apiVersion}/analytics/reportTypes/${name}`,
      });
    }
    return {
      reference,
      status: 'target-present',
      reason: 'Exact Analytics report schema observed; local ReportType and column prerequisites remain separate.',
      evidence: { ...evidence, source: `/services/data/v${evidence.apiVersion}/analytics/reportTypes/${name}` },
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
  const columnKey = reportColumnKey(key, schema);
  const matches = schema.reportTypeMetadata!.categories!.flatMap((category) =>
    Object.entries(category.columns).filter(([name]) => name === columnKey)
  );
  const unknown: ReferenceResolution = {
    reference,
    evidence,
    status: 'target-unknown',
    reason: 'Report column has no unique, verified schema field binding.',
  };
  if (matches.length !== 1) return { ...unknown, status: matches.length > 1 ? 'ambiguous' : 'target-unknown' };
  const column = matches[0][1];
  const binding = await bindReportFieldPath(column.fullyQualifiedName, column.entityColumnName, describe);
  if (binding.status !== 'target-present') return { ...unknown, status: binding.status };
  return {
    reference,
    status: 'target-present',
    boundReferences: [...new Set(binding.boundReferences)],
    reason: 'Exact Analytics column and object field path verified; local definitions remain prerequisites.',
    evidence: {
      ...evidence,
      source: [
        evidence.source,
        ...binding.owners.map((owner) => `/services/data/v${evidence.apiVersion}/sobjects/${owner}/describe`),
      ].join('; '),
    },
  };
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
