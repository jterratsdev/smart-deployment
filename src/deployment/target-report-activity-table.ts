import type { TargetDescribe, TargetObjectDescription } from './target-object-schema.js';
import type { ReportPathBinding } from './target-report-relationship.js';
import { findReportJoinFields } from './target-report-join-field.js';

/** Analytics Activity joins represent both concrete activity record types. */
export async function bindReportActivityTable(
  parent: Extract<ReportPathBinding, { status: 'target-present' }>,
  foreignKey: string,
  describe: TargetDescribe
): Promise<ReportPathBinding> {
  if (!['What', 'Who'].includes(foreignKey)) return { status: 'target-unknown' };
  const [task, event] = await Promise.all(
    ['Task', 'Event'].map((owner) => bindSource(parent.schema, owner, foreignKey, describe))
  );
  if (task.status === 'ambiguous' || event.status === 'ambiguous') return { status: 'ambiguous' };
  if (task.status !== 'target-present' || event.status !== 'target-present') return { status: 'target-unknown' };
  return {
    status: 'target-present',
    schema: { name: 'Activity', fields: [] },
    activitySources: { task: task.schema, event: event.schema },
    owners: [...new Set([...parent.owners, 'Activity', 'Task', 'Event'])],
    boundReferences: [
      ...new Set([
        ...parent.boundReferences,
        'CustomObject:Activity',
        `CustomField:Activity.${foreignKey}Id`,
        ...task.boundReferences,
        ...event.boundReferences,
      ]),
    ],
  };
}

async function bindSource(
  parent: TargetObjectDescription,
  owner: string,
  foreignKey: string,
  describe: TargetDescribe
): Promise<ReportPathBinding> {
  const schema = await describe(owner);
  if (schema?.name !== owner || !Array.isArray(schema.fields)) return { status: 'target-unknown' };
  const keys = findReportJoinFields(schema, foreignKey);
  if (keys.length !== 1) return { status: keys.length > 1 ? 'ambiguous' : 'target-unknown' };
  const key = keys[0];
  const edges =
    parent.childRelationships?.filter((edge) => edge.childSObject === owner && edge.field === key.name) ?? [];
  if (edges.length > 1) return { status: 'ambiguous' };
  if (edges.length !== 1 || !key.referenceTo?.includes(parent.name)) return { status: 'target-unknown' };
  return {
    status: 'target-present',
    schema,
    owners: [owner],
    boundReferences: [`CustomObject:${owner}`, `CustomField:${owner}.${key.name}`],
  };
}
