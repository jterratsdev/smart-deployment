import type { TargetDescribe, TargetObjectDescription } from './target-object-schema.js';
import type { TargetReportDescription } from './target-report-projection.js';
import type { ReportFieldBinding } from './target-report-field-path.js';
import { bindActivityLookup } from './target-report-activity-lookup.js';

export async function bindReportActivityColumn(
  field: string,
  sources: { task: TargetObjectDescription; event: TargetObjectDescription },
  report: TargetReportDescription,
  describe: TargetDescribe
): Promise<ReportFieldBinding> {
  const columns = report.reportTypeMetadata.categories.flatMap((category) =>
    Object.entries(category.columns).filter(([key]) => key === `Activity.${field}` || key === `Activity.${field}.Name`)
  );
  if (columns.length !== 1) return { status: columns.length > 1 ? 'ambiguous' : 'target-unknown' };
  const [identity, column] = columns[0];
  const concrete = [sources.task, sources.event];
  if (identity.endsWith('.Name')) return bindActivityLookup(field, column, concrete, describe);
  if (field === 'ActivityTimeOnly') return bindActivityTime(column, identity, sources);
  if (
    column.fullyQualifiedName !== identity ||
    column.entityColumnName !== `Activity.${field}` ||
    !column.dataType ||
    column.isCustom !== field.endsWith('__c')
  )
    return { status: 'target-unknown' };
  const matches = concrete.map((schema) => ({ schema, fields: schema.fields.filter((item) => item.name === field) }));
  if (matches.some((match) => match.fields.length > 1)) return { status: 'ambiguous' };
  const present = matches.filter((match) => match.fields.length === 1);
  const isDiscriminator = field === 'IsTask' && column.dataType === 'boolean' && column.isLookup === false;
  if ((column.isCustom && present.length !== 2) || (!isDiscriminator && present.length === 0))
    return { status: 'target-unknown' };
  return {
    status: 'target-present',
    owners: present.map((match) => match.schema.name),
    boundReferences: [
      `CustomField:Activity.${field}`,
      ...present.map((match) => `CustomField:${match.schema.name}.${field}`),
    ],
  };
}

function bindActivityTime(
  column: TargetReportDescription['reportTypeMetadata']['categories'][number]['columns'][string],
  identity: string,
  sources: { task: TargetObjectDescription; event: TargetObjectDescription }
): ReportFieldBinding {
  if (
    column.fullyQualifiedName !== identity ||
    column.entityColumnName !== 'Activity.ActivityDate' ||
    column.dataType !== 'time' ||
    column.isCustom !== false ||
    column.isLookup !== false
  )
    return { status: 'target-unknown' };
  // Analytics exposes Due Time under ActivityDate; preserve both date and event-time inputs.
  const inputs = [
    [sources.task, 'ActivityDate'],
    [sources.event, 'ActivityDate'],
    [sources.event, 'ActivityDateTime'],
    [sources.event, 'IsAllDayEvent'],
  ] as const;
  const counts = inputs.map(([schema, name]) => schema.fields.filter((item) => item.name === name).length);
  if (counts.some((count) => count > 1)) return { status: 'ambiguous' };
  if (counts.some((count) => count !== 1)) return { status: 'target-unknown' };
  return {
    status: 'target-present',
    owners: ['Task', 'Event'],
    boundReferences: [
      'CustomField:Activity.ActivityTimeOnly',
      'CustomField:Activity.ActivityDate',
      ...inputs.map(([schema, name]) => `CustomField:${schema.name}.${name}`),
    ],
  };
}
