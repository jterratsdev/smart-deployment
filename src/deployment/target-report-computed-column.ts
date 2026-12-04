import type { TargetDescribe } from './target-object-schema.js';
import { bindReportFieldPath, type ReportFieldBinding } from './target-report-field-path.js';
import type { TargetReportSchemaDescription } from './target-report-schema-observer.js';

/** CaseList OPEN is the inverse of CLOSED; Case.Status controls Case.IsClosed. */
export async function bindComputedReportColumn(
  key: string,
  schema: TargetReportSchemaDescription,
  describe: TargetDescribe
): Promise<ReportFieldBinding> {
  const unknown: ReportFieldBinding = { status: 'target-unknown' };
  if (
    key !== 'OPEN' ||
    schema.attributes?.reportType !== 'CaseList' ||
    schema.reportMetadata?.reportType?.type !== 'CaseList'
  )
    return unknown;
  const metadata = schema.reportTypeMetadata;
  if (metadata?.objectRelationships?.length !== 1 || metadata.objectRelationships[0].primaryEntityField !== 'CASE_ID')
    return unknown;
  const columns = metadata.categories?.flatMap((category) => Object.entries(category.columns)) ?? [];
  const selected = ['OPEN', 'CLOSED', 'CASE_ID'].map((name) => columns.filter(([column]) => column === name));
  if (selected.some((matches) => matches.length !== 1)) return unknown;
  const [open, closed, identity] = selected.map((matches) => matches[0][1]);
  if (
    open.dataType !== 'boolean' ||
    open.isCustom !== false ||
    open.isLookup !== false ||
    open.entityColumnName !== undefined ||
    open.fullyQualifiedName !== undefined ||
    closed.dataType !== 'boolean' ||
    closed.entityColumnName !== 'Case.IsClosed' ||
    closed.fullyQualifiedName !== 'Case.IsClosed' ||
    identity.entityColumnName !== 'Case.Id' ||
    identity.fullyQualifiedName !== 'Case.Id'
  )
    return unknown;
  const bindings = await Promise.all(
    ['Id', 'IsClosed', 'Status'].map((field) => bindReportFieldPath(`Case.${field}`, `Case.${field}`, describe))
  );
  if (bindings.some((binding) => binding.status === 'ambiguous')) return { status: 'ambiguous' };
  if (bindings.some((binding) => binding.status !== 'target-present')) return unknown;
  return {
    status: 'target-present',
    owners: ['Case'],
    boundReferences: [
      ...new Set(bindings.flatMap((binding) => (binding.status === 'target-present' ? binding.boundReferences : []))),
    ],
  };
}
