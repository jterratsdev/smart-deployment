import type { TargetDescribe, TargetObjectDescription } from './target-object-schema.js';
import type { TargetReportDescription } from './target-report-projection.js';
import type { ReportFieldBinding } from './target-report-field-path.js';

type Column = TargetReportDescription['reportTypeMetadata']['categories'][number]['columns'][string];

export async function bindActivityLookup(
  field: string,
  column: Column,
  sources: TargetObjectDescription[],
  describe: TargetDescribe
): Promise<ReportFieldBinding> {
  const owner = column.lookupParentEntity;
  if (
    !owner ||
    column.fullyQualifiedName !== `Activity.${field}.Name` ||
    column.entityColumnName !== `${owner}.Name` ||
    column.isLookup !== true ||
    column.isCustom !== false ||
    column.dataType !== 'string'
  )
    return { status: 'target-unknown' };
  const references = new Set<string>([`CustomField:Activity.${field}Id`]);
  const owners = new Set<string>();
  for (const source of sources) {
    const keys = source.fields.filter((key) => key.relationshipName === field);
    if (keys.length !== 1) return { status: keys.length > 1 ? 'ambiguous' : 'target-unknown' };
    const key = keys[0];
    const targets = [...new Set(key.referenceTo ?? [])];
    if (!matchesDisplayTargets(source.name, field, owner, targets)) return { status: 'target-unknown' };
    references.add(`CustomField:${source.name}.${key.name}`);
    for (const target of targets) {
      owners.add(target);
      references.add(`CustomObject:${target}`);
      references.add(`CustomField:${target}.Name`);
    }
  }
  const targets = [...owners];
  const schemas = await Promise.all(targets.map((target) => describe(target)));
  for (const [index, schema] of schemas.entries()) {
    if (schema?.name !== targets[index] || !Array.isArray(schema.fields)) return { status: 'target-unknown' };
    const names = schema.fields.filter((name) => name.name === 'Name');
    if (names.length !== 1) return { status: names.length > 1 ? 'ambiguous' : 'target-unknown' };
  }
  return { status: 'target-present', owners: [...owners], boundReferences: [...references] };
}

function matchesDisplayTargets(source: string, field: string, owner: string, targets: string[]): boolean {
  if (field === 'Who' && owner === 'Name')
    return targets.length === 2 && targets.includes('Contact') && targets.includes('Lead');
  if (field === 'Owner' && owner === 'Owner')
    return (
      targets.length === 2 && targets.includes('User') && targets.includes(source === 'Task' ? 'Group' : 'Calendar')
    );
  return !owner.includes('__') && targets.length === 1 && targets[0] === owner;
}
