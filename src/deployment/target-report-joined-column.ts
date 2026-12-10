import type { ReferenceEvidence, ReferenceResolution } from '../types/reference-resolution.js';
import type { TargetDescribe } from './target-object-schema.js';
import type { ReportPathBinding } from './target-report-relationship.js';
import type { TargetReportDescribe, TargetReportDescription } from './target-report-projection.js';
import { bindReportRootLookup } from './target-report-root-lookup.js';
import type { ReportFieldBinding } from './target-report-field-path.js';
import { bindReportPolymorphicColumn } from './target-report-polymorphic-column.js';
import { bindReportActivityColumn } from './target-report-activity-column.js';
import { bindReportPrimaryPartner } from './target-report-primary-partner.js';

type JoinedColumnQuery = {
  reference: string;
  reportName: string;
  table: string;
  field: string;
  binding: Extract<ReportPathBinding, { status: 'target-present' }>;
  evidence: ReferenceEvidence;
};

/** The table binder proves joins; Analytics identifies the column's physical or projected owner. */
export function createTargetReportJoinedColumnObserver(
  describe: TargetDescribe,
  reportDescribe?: TargetReportDescribe
): (query: JoinedColumnQuery) => Promise<ReferenceResolution> {
  const reports = new Map<string, Promise<TargetReportDescription | undefined>>();
  return async (query: JoinedColumnQuery): Promise<ReferenceResolution> => {
    const unknown: ReferenceResolution = {
      reference: query.reference,
      status: 'target-unknown',
      evidence: query.evidence,
      reason: 'No exact Analytics column was verified on the bound joined table.',
    };
    if (
      !reportDescribe ||
      !/^[A-Za-z]\w*(?:\.[A-Za-z]\w*)?$/.test(query.field) ||
      (query.field.includes('__') && !query.binding.activitySources)
    )
      return unknown;
    if (!reports.has(query.reportName))
      reports.set(
        query.reportName,
        reportDescribe(query.reportName).catch(() => undefined)
      );
    const report = await reports.get(query.reportName);
    const table = verifiedTable(query, report);
    if (!table || !report) return unknown;
    const matches = report.reportTypeMetadata.categories.flatMap((category) =>
      Object.entries(category.columns).filter(([key]) => key === `${table.alias}.${query.field}`)
    );
    if (matches.length > 1) return { ...unknown, status: 'ambiguous' };
    const binding = query.binding.activitySources
      ? await bindReportActivityColumn(query.field, query.binding.activitySources, report, describe)
      : matches.length === 0
      ? await bindJoinedLookup(query, table, report, describe)
      : bindScalar(query, table, matches[0][1]);
    if (binding.status !== 'target-present') return { ...unknown, status: binding.status };
    return {
      reference: query.reference,
      status: 'target-present',
      boundReferences: [...new Set([...query.binding.boundReferences, ...binding.boundReferences])],
      reason:
        'Exact Analytics column bound to its verified joined-table owner; local joins and fields remain prerequisites.',
      evidence: {
        ...query.evidence,
        source: [
          `/services/data/v${query.evidence.apiVersion}/analytics/reportTypes/${query.reportName}__c`,
          ...new Set(
            [...query.binding.owners, ...binding.owners]
              .filter((owner) => owner !== 'Activity' || !query.binding.activitySources)
              .map((owner) => `/services/data/v${query.evidence.apiVersion}/sobjects/${owner}/describe`)
          ),
        ].join('; '),
      },
    };
  };
}

function verifiedTable(
  query: JoinedColumnQuery,
  report?: TargetReportDescription
): { alias: string; owner: string } | undefined {
  const index = query.table.split('.').length - 1;
  const metadata = report?.reportTypeMetadata;
  const detail = metadata?.apiCustomReportTypeDetail;
  const owner = metadata?.objects?.[index]?.apiName;
  const alias = detail?.objects?.[index]?.entityApiName.replaceAll('-', '_');
  if (
    index < 1 ||
    !owner ||
    !alias ||
    !/^[A-Za-z]\w*$/.test(alias) ||
    [owner, query.binding.schema.name, alias].some((name) => name.includes('__')) ||
    report?.attributes?.reportType !== `${query.reportName}__c` ||
    report.reportMetadata?.reportType?.type !== `${query.reportName}__c` ||
    detail?.apiName !== query.reportName ||
    metadata?.objects[0]?.apiName !== query.table.split('.')[0] ||
    detail.objects[0]?.joinType !== 'root' ||
    !query.binding.owners.includes(owner) ||
    !Array.isArray(metadata.categories)
  )
    return undefined;
  return { alias, owner };
}

function bindScalar(
  query: JoinedColumnQuery,
  table: { alias: string; owner: string },
  column: TargetReportDescription['reportTypeMetadata']['categories'][number]['columns'][string]
): ReportFieldBinding {
  const owner = column.entityColumnName.split('.')[0];
  if (
    ![table.owner, query.binding.schema.name].includes(owner) ||
    column.entityColumnName !== `${owner}.${query.field}` ||
    column.fullyQualifiedName !== `${table.alias}.${query.field}` ||
    column.isCustom !== false ||
    column.isLookup !== false ||
    !column.dataType
  )
    return { status: 'target-unknown' };
  return {
    status: 'target-present',
    owners: [owner],
    boundReferences: [`CustomObject:${owner}`, `CustomField:${owner}.${query.field}`],
  };
}

async function bindJoinedLookup(
  query: JoinedColumnQuery,
  table: { alias: string; owner: string },
  report: TargetReportDescription,
  describe: TargetDescribe
): Promise<ReportFieldBinding> {
  const owners = [...new Set([table.owner, query.binding.schema.name])];
  const schemas = await Promise.all(owners.map((owner) => describe(owner)));
  if (query.field === 'PrimaryPartnerAccount' && query.binding.schema.name === 'Opportunity')
    return bindReportPrimaryPartner(query.binding.schema, table.alias, report, describe);
  if (query.field.includes('.')) {
    const verified = schemas.filter((schema, index) => schema?.name === owners[index]);
    if (verified.some((schema) => !schema) || verified.length !== owners.length) return { status: 'target-unknown' };
    return bindReportPolymorphicColumn(
      { prefix: table.alias, field: query.field, schemas: verified.filter((schema) => schema !== undefined) },
      report,
      describe
    );
  }
  const parents = schemas.filter(
    (schema, index) =>
      schema?.name === owners[index] && schema.fields.some((field) => field.name === `${query.field}Id`)
  );
  if (parents.length !== 1) return { status: parents.length > 1 ? 'ambiguous' : 'target-unknown' };
  const schema = parents[0]!;
  return bindReportRootLookup(
    { table: schema.name, field: query.field, schema, columnPrefix: table.alias },
    report,
    describe
  );
}
