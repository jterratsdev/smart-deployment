import type { TargetDescribe } from './target-object-schema.js';
import { bindReportActivityTable } from './target-report-activity-table.js';
import { bindReportChild, bindReportTable, type ReportPathBinding } from './target-report-relationship.js';
import {
  createTargetReportProjection,
  type TargetReportDescribe,
  type TargetReportDescription,
} from './target-report-projection.js';

/** Follow a report projection before descending into its next child table. */
export function createTargetReportTableBinder(
  describe: TargetDescribe,
  reportDescribe?: TargetReportDescribe
): (name: string, path: string) => Promise<ReportPathBinding> {
  const reports = new Map<string, Promise<TargetReportDescription>>();
  const readReport: TargetReportDescribe = (name) => {
    if (!reports.has(name))
      reports.set(
        name,
        reportDescribe ? reportDescribe(name) : Promise.reject(new Error('Report describe unavailable'))
      );
    return reports.get(name)!;
  };
  const project = createTargetReportProjection(describe, readReport);
  return async (name, path) => {
    const direct = await bindReportTable(path, describe);
    if (direct.status !== 'target-unknown') return project(name, direct);
    return bindProjectedPath(name, path, describe, readReport, project);
  };
}

async function bindProjectedPath(
  name: string,
  path: string,
  describe: TargetDescribe,
  readReport: TargetReportDescribe,
  project: ReturnType<typeof createTargetReportProjection>
): Promise<ReportPathBinding> {
  const [root, ...relationships] = path.split('.');
  const binding = await bindReportTable(root, describe);
  if (binding.status !== 'target-present') return binding;
  const metadata = (await readReport(name).catch(() => undefined))?.reportTypeMetadata;
  if (
    metadata?.apiCustomReportTypeDetail.apiName !== name ||
    metadata.objects[0]?.apiName !== root ||
    metadata.apiCustomReportTypeDetail.objects[0]?.entityApiName !== root
  )
    return { status: 'target-unknown' };
  return followProjectedPath({ name, metadata, relationships, describe, project }, binding, [root]);
}

type ReportTraversal = {
  name: string;
  metadata: TargetReportDescription['reportTypeMetadata'];
  relationships: string[];
  describe: TargetDescribe;
  project: ReturnType<typeof createTargetReportProjection>;
};

async function followProjectedPath(
  context: ReportTraversal,
  binding: Extract<ReportPathBinding, { status: 'target-present' }>,
  tableOwners: string[]
): Promise<ReportPathBinding> {
  const index = tableOwners.length - 1;
  const relationship = context.relationships[index];
  if (!relationship) return binding;
  const childObject = context.metadata.objects[index + 1]?.apiName;
  const foreignKey = context.metadata.apiCustomReportTypeDetail.objects[index + 1]?.foreignKeyField;
  if (!childObject || !foreignKey) return { status: 'target-unknown' };
  if (childObject === 'Activity') {
    const table = context.metadata.apiCustomReportTypeDetail.objects[index + 1];
    if (relationship !== 'Activities' || table.entityApiName !== 'Activity' || context.relationships[index + 1])
      return { status: 'target-unknown' };
    return bindReportActivityTable(binding, foreignKey, context.describe);
  }
  const child = await bindReportChild(binding.schema, relationship, context.describe, { childObject, foreignKey });
  if (child.status !== 'target-present') return child;
  const nextOwners = [...tableOwners, child.schema.name];
  const projected = await context.project(context.name, {
    ...child,
    owners: nextOwners,
    boundReferences: [...new Set([...binding.boundReferences, ...child.boundReferences])],
  });
  if (projected.status !== 'target-present') return projected;
  const next = { ...projected, owners: [...new Set([...binding.owners, ...projected.owners])] };
  return followProjectedPath(context, next, nextOwners);
}
