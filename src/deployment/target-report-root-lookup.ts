import type { TargetDescribe, TargetObjectDescription } from './target-object-schema.js';
import type { TargetReportDescription } from './target-report-projection.js';
import type { ReportFieldBinding } from './target-report-field-path.js';

/** Some standard report lookup aliases have no Data API relationshipName. */
export async function bindReportRootLookup(
  query: { table: string; field: string; schema: TargetObjectDescription },
  report: TargetReportDescription,
  describe: TargetDescribe
): Promise<ReportFieldBinding> {
  const unknown: ReportFieldBinding = { status: 'target-unknown' };
  const identity = `${query.table}.${query.field}.Name`;
  const columns = report.reportTypeMetadata.categories.flatMap((category) =>
    Object.entries(category.columns).filter(([key]) => key === identity)
  );
  if (columns.length !== 1) return { status: columns.length > 1 ? 'ambiguous' : 'target-unknown' };
  const column = columns[0][1];
  if (
    column.fullyQualifiedName !== identity ||
    column.entityColumnName !== `${query.field}.Name` ||
    column.lookupParentEntity !== query.field ||
    column.isCustom !== false ||
    column.isLookup !== false ||
    column.dataType !== 'string'
  )
    return unknown;
  const links = query.schema.fields.filter((field) => field.name === `${query.field}Id`);
  if (links.length !== 1) return { status: links.length > 1 ? 'ambiguous' : 'target-unknown' };
  const link = links[0];
  if (Boolean(link.relationshipName) || link.referenceTo?.length !== 1 || link.referenceTo[0] !== query.field)
    return unknown;
  const schema = await describe(query.field);
  if (schema?.name !== query.field || !Array.isArray(schema.fields)) return unknown;
  const names = schema.fields.filter((field) => field.nameField === true);
  if (names.length !== 1) return { status: names.length > 1 ? 'ambiguous' : 'target-unknown' };
  if (names[0].name !== 'Name') return unknown;
  return {
    status: 'target-present',
    owners: [query.table, schema.name],
    boundReferences: [
      `CustomObject:${query.table}`,
      `CustomField:${query.table}.${link.name}`,
      `CustomObject:${schema.name}`,
      `CustomField:${schema.name}.Name`,
    ],
  };
}
