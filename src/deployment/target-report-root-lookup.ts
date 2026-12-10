import type { TargetDescribe, TargetObjectDescription } from './target-object-schema.js';
import type { TargetReportDescription } from './target-report-projection.js';
import type { ReportFieldBinding } from './target-report-field-path.js';

/** Some standard report lookup aliases have no Data API relationshipName. */
export async function bindReportRootLookup(
  query: { table: string; field: string; schema: TargetObjectDescription; columnPrefix?: string },
  report: TargetReportDescription,
  describe: TargetDescribe
): Promise<ReportFieldBinding> {
  const unknown: ReportFieldBinding = { status: 'target-unknown' };
  const identity = `${query.columnPrefix ?? query.table}.${query.field}.Name`;
  const columns = report.reportTypeMetadata.categories.flatMap((category) =>
    Object.entries(category.columns).filter(([key]) => key === identity)
  );
  if (columns.length !== 1) return { status: columns.length > 1 ? 'ambiguous' : 'target-unknown' };
  const column = columns[0][1];
  const owner = column.lookupParentEntity;
  if (
    !owner ||
    !/^[A-Za-z]\w*$/.test(owner) ||
    owner.includes('__') ||
    column.fullyQualifiedName !== identity ||
    column.entityColumnName !== `${owner}.Name` ||
    column.isCustom !== false ||
    typeof column.isLookup !== 'boolean' ||
    column.dataType !== 'string'
  )
    return unknown;
  const localFields = bindLookupFields(query, owner, column.isLookup);
  if (!Array.isArray(localFields)) return localFields;
  const schema = await describe(owner);
  if (schema?.name !== owner || !Array.isArray(schema.fields)) return unknown;
  const names = schema.fields.filter((field) => field.nameField === true);
  if (names.length !== 1) return { status: names.length > 1 ? 'ambiguous' : 'target-unknown' };
  if (names[0].name !== 'Name') return unknown;
  return {
    status: 'target-present',
    owners: [query.table, schema.name],
    boundReferences: [
      `CustomObject:${query.table}`,
      ...localFields,
      `CustomObject:${schema.name}`,
      `CustomField:${schema.name}.Name`,
    ],
  };
}

function bindLookupFields(
  query: { table: string; field: string; schema: TargetObjectDescription },
  owner: string,
  isLookup: boolean
): string[] | { status: 'ambiguous' | 'target-unknown' } {
  const links = query.schema.fields.filter((field) => field.name === `${query.field}Id`);
  if (links.length > 1) return { status: 'ambiguous' };
  const link = links[0];
  if (!link) {
    if (!isLookup) return { status: 'target-unknown' };
    // Candidate local keys preserve ordering/exclusions; neither is asserted available through Data API.
    return [`CustomField:${query.table}.${query.field}`, `CustomField:${query.table}.${query.field}Id`];
  }
  if (
    (Boolean(link.relationshipName) && link.relationshipName !== query.field) ||
    link.referenceTo?.length !== 1 ||
    link.referenceTo[0] !== owner
  )
    return { status: 'target-unknown' };
  return [`CustomField:${query.table}.${link.name}`];
}
