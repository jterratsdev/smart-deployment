import type { TargetDescribe, TargetObjectDescription } from './target-object-schema.js';
import { findReportJoinFields } from './target-report-join-field.js';

export type ReportPathBinding =
  | {
      status: 'target-present';
      schema: TargetObjectDescription;
      boundReferences: string[];
      owners: string[];
      activitySources?: { task: TargetObjectDescription; event: TargetObjectDescription };
    }
  | { status: 'target-unknown' | 'ambiguous' };

/** Prove each child join using both sides of the relationship, not pluralization heuristics. */
export async function bindReportTable(path: string, describe: TargetDescribe): Promise<ReportPathBinding> {
  if (!/^[A-Za-z][\w]*(?:\.[A-Za-z][\w]*)*$/.test(path)) return { status: 'target-unknown' };
  const [owner, ...relationships] = path.split('.');
  const schema = await describe(owner);
  if (schema?.name !== owner || !Array.isArray(schema.fields)) return { status: 'target-unknown' };
  return followRelationships(
    { status: 'target-present', schema, boundReferences: [`CustomObject:${owner}`], owners: [owner] },
    relationships,
    describe
  );
}

async function followRelationships(
  binding: ReportPathBinding,
  relationships: string[],
  describe: TargetDescribe
): Promise<ReportPathBinding> {
  if (binding.status !== 'target-present' || relationships.length === 0) return binding;
  const child = await bindReportChild(binding.schema, relationships[0], describe);
  if (child.status !== 'target-present') return child;
  return followRelationships(
    {
      ...child,
      boundReferences: [...new Set([...binding.boundReferences, ...child.boundReferences])],
      owners: [...binding.owners, ...child.owners],
    },
    relationships.slice(1),
    describe
  );
}

export async function bindReportChild(
  parent: TargetObjectDescription,
  relationship: string,
  describe: TargetDescribe,
  reportJoin?: { childObject: string; foreignKey: string }
): Promise<ReportPathBinding> {
  let matches = parent.childRelationships?.filter((item) => item.relationshipName === relationship) ?? [];
  if (matches.length === 0 && reportJoin?.childObject === relationship) {
    matches =
      parent.childRelationships?.filter(
        (item) => !item.relationshipName && item.childSObject === reportJoin.childObject
      ) ?? [];
  }
  if (matches.length > 1) return { status: 'ambiguous' };
  const child = matches[0];
  if (
    !child ||
    [parent.name, child.childSObject, child.field].some((name) => !/^[A-Za-z][\w]*$/.test(name) || name.includes('__'))
  )
    return { status: 'target-unknown' };
  const schema = await describe(child.childSObject);
  if (schema?.name !== child.childSObject || !Array.isArray(schema.fields)) return { status: 'target-unknown' };
  if (reportJoin) {
    const keys = findReportJoinFields(schema, reportJoin.foreignKey);
    if (keys.length > 1) return { status: 'ambiguous' };
    if (schema.name !== reportJoin.childObject || keys.length !== 1 || keys[0].name !== child.field)
      return { status: 'target-unknown' };
  }
  const fields = schema.fields.filter((field) => field.name === child.field);
  if (fields.length > 1) return { status: 'ambiguous' };
  if (fields.length !== 1 || !fields[0].referenceTo?.includes(parent.name)) return { status: 'target-unknown' };
  return {
    status: 'target-present',
    schema,
    boundReferences: [`CustomObject:${schema.name}`, `CustomField:${schema.name}.${child.field}`],
    owners: [schema.name],
  };
}
