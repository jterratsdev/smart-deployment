import type { TargetDescribe, TargetObjectDescription } from './target-object-schema.js';
import type { TargetReportDescription } from './target-report-projection.js';
import type { ReportFieldBinding } from './target-report-field-path.js';

/** A type-qualified Analytics column selects one observed target of a polymorphic lookup. */
export async function bindReportPolymorphicColumn(
  query: { prefix: string; field: string; schemas: TargetObjectDescription[] },
  report: TargetReportDescription,
  describe: TargetDescribe
): Promise<ReportFieldBinding> {
  const unknown: ReportFieldBinding = { status: 'target-unknown' };
  const parts = /^([A-Za-z]\w*)\.([A-Za-z]\w*)$/.exec(query.field);
  if (!parts || parts.some((part) => part.includes('__'))) return unknown;
  const [, relationship, owner] = parts;
  const identity = `${query.prefix}.${query.field}.Name`;
  const columns = report.reportTypeMetadata.categories.flatMap((category) =>
    Object.entries(category.columns).filter(([key]) => key === identity)
  );
  if (columns.length !== 1) return { status: columns.length > 1 ? 'ambiguous' : 'target-unknown' };
  const column = columns[0][1];
  if (
    column.fullyQualifiedName !== identity ||
    column.entityColumnName !== `${owner}.Name` ||
    column.lookupParentEntity !== owner ||
    column.isCustom !== false ||
    column.isLookup !== true ||
    column.dataType !== 'string'
  )
    return unknown;
  const links = query.schemas.flatMap((schema) =>
    schema.fields.filter((field) => field.relationshipName === relationship).map((field) => ({ schema, field }))
  );
  if (links.length !== 1) return { status: links.length > 1 ? 'ambiguous' : 'target-unknown' };
  const { schema: parent, field } = links[0];
  if (field.name.includes('__') || !field.referenceTo?.includes(owner)) return unknown;
  const target = await describe(owner);
  if (target?.name !== owner || !Array.isArray(target.fields)) return unknown;
  const names = target.fields.filter((item) => item.nameField === true);
  if (names.length !== 1) return { status: names.length > 1 ? 'ambiguous' : 'target-unknown' };
  if (names[0].name !== 'Name') return unknown;
  return {
    status: 'target-present',
    owners: [parent.name, owner],
    boundReferences: [
      `CustomObject:${parent.name}`,
      `CustomField:${parent.name}.${field.name}`,
      `CustomObject:${owner}`,
      `CustomField:${owner}.Name`,
    ],
  };
}
