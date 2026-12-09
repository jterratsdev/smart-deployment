import type { ReferenceEvidence, ReferenceResolution } from '../types/reference-resolution.js';
import type { ReportPathBinding } from './target-report-relationship.js';
import type { TargetReportDescribe, TargetReportDescription } from './target-report-projection.js';

type RootColumnQuery = {
  reference: string;
  reportName: string;
  table: string;
  field: string;
  binding: Extract<ReportPathBinding, { status: 'target-present' }>;
  evidence: ReferenceEvidence;
};

/** Analytics may expose standard report columns that Data API describe omits. */
export function createTargetReportRootColumnObserver(
  describe?: TargetReportDescribe
): (query: RootColumnQuery) => Promise<ReferenceResolution> {
  const reports = new Map<string, Promise<TargetReportDescription | undefined>>();
  return async (query: RootColumnQuery): Promise<ReferenceResolution> => {
    const unknown: ReferenceResolution = {
      reference: query.reference,
      status: 'target-unknown',
      evidence: query.evidence,
      reason: 'No exact standard root column was verified in Analytics.',
    };
    if (!describe || !isStandardRoot(query)) return unknown;
    if (!reports.has(query.reportName))
      reports.set(
        query.reportName,
        describe(query.reportName).catch(() => undefined)
      );
    const report = await reports.get(query.reportName);
    if (!hasExactRoot(report, query)) return unknown;
    const identity = `${query.table}.${query.field}`;
    const matches = report!.reportTypeMetadata.categories.flatMap((category) =>
      Object.entries(category.columns).filter(([key]) => key === identity)
    );
    if (matches.length !== 1) return { ...unknown, status: matches.length > 1 ? 'ambiguous' : 'target-unknown' };
    const column = matches[0][1];
    if (
      column.entityColumnName !== identity ||
      column.fullyQualifiedName !== identity ||
      column.isCustom !== false ||
      column.isLookup !== false ||
      !column.dataType
    )
      return unknown;
    return {
      reference: query.reference,
      status: 'target-present',
      boundReferences: [...new Set([...query.binding.boundReferences, `CustomField:${identity}`])],
      reason: 'Exact standard Analytics root column observed; no generic field availability is inferred.',
      evidence: {
        ...query.evidence,
        source:
          `/services/data/v${query.evidence.apiVersion}/analytics/reportTypes/${query.reportName}__c; ` +
          `/services/data/v${query.evidence.apiVersion}/sobjects/${query.table}/describe`,
      },
    };
  };
}

function isStandardRoot(query: RootColumnQuery): boolean {
  return (
    /^[A-Za-z]\w*$/.test(query.table) &&
    !query.table.includes('__') &&
    /^[A-Za-z]\w*$/.test(query.field) &&
    !query.field.includes('__') &&
    query.binding.owners.length === 1 &&
    query.binding.owners[0] === query.table &&
    query.binding.schema.name === query.table
  );
}

function hasExactRoot(report: TargetReportDescription | undefined, query: RootColumnQuery): boolean {
  const metadata = report?.reportTypeMetadata;
  const detail = metadata?.apiCustomReportTypeDetail;
  return (
    report?.attributes?.reportType === `${query.reportName}__c` &&
    report.reportMetadata?.reportType?.type === `${query.reportName}__c` &&
    detail?.apiName === query.reportName &&
    metadata?.objects?.length === 1 &&
    metadata.objects[0].apiName === query.table &&
    detail.objects?.length === 1 &&
    detail.objects[0].entityApiName === query.table &&
    detail.objects[0].joinType === 'root' &&
    Array.isArray(metadata.categories)
  );
}
