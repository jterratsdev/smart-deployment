import type { TargetDescribe } from './target-object-schema.js';
import { bindReportFieldPath, type ReportFieldBinding } from './target-report-field-path.js';
import type { TargetReportSchemaDescription } from './target-report-schema-observer.js';

/** Bind only native derived columns with verified concrete prerequisites. */
export function bindComputedReportColumn(
  key: string,
  schema: TargetReportSchemaDescription,
  describe: TargetDescribe
): Promise<ReportFieldBinding> {
  if (key === 'TASK') return bindActivityKind(schema, describe);
  if (key === 'OPEN') return bindCaseOpen(schema, describe);
  return Promise.resolve({ status: 'target-unknown' });
}

async function bindCaseOpen(
  schema: TargetReportSchemaDescription,
  describe: TargetDescribe
): Promise<ReportFieldBinding> {
  const unknown: ReportFieldBinding = { status: 'target-unknown' };
  if (schema.attributes?.reportType !== 'CaseList' || schema.reportMetadata?.reportType?.type !== 'CaseList')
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

async function bindActivityKind(
  schema: TargetReportSchemaDescription,
  describe: TargetDescribe
): Promise<ReportFieldBinding> {
  const unknown: ReportFieldBinding = { status: 'target-unknown' };
  const metadata = schema.reportTypeMetadata;
  if (
    schema.attributes?.reportType !== 'Activity' ||
    schema.reportMetadata?.reportType?.type !== 'Activity' ||
    metadata?.objectRelationships?.length !== 1 ||
    metadata.objectRelationships[0].primaryEntityField !== 'ACTIVITY_ID'
  )
    return unknown;
  const columns = metadata.categories?.flatMap((category) => Object.entries(category.columns)) ?? [];
  const selected = ['TASK', 'ACTIVITY_ID'].map((name) => columns.filter(([column]) => column === name));
  if (selected.some((matches) => matches.length !== 1)) return unknown;
  const [kind, identity] = selected.map((matches) => matches[0][1]);
  if (
    kind.dataType !== 'boolean' ||
    kind.isCustom !== false ||
    kind.isLookup !== false ||
    kind.entityColumnName !== 'Activity.IsTask' ||
    kind.fullyQualifiedName !== 'Activity.IsTask' ||
    identity.entityColumnName !== 'Activity.Id' ||
    identity.fullyQualifiedName !== 'Activity.Id'
  )
    return unknown;
  const bindings = await Promise.all(
    ['Task', 'Event'].map((owner) => bindReportFieldPath(`${owner}.Id`, `${owner}.Id`, describe))
  );
  if (bindings.some((binding) => binding.status === 'ambiguous')) return { status: 'ambiguous' };
  if (bindings.some((binding) => binding.status !== 'target-present')) return unknown;
  return {
    status: 'target-present',
    owners: ['Task', 'Event'],
    boundReferences: [
      'CustomObject:Activity',
      'CustomField:Activity.Id',
      'CustomField:Activity.IsTask',
      ...bindings.flatMap((binding) => (binding.status === 'target-present' ? binding.boundReferences : [])),
    ],
  };
}
