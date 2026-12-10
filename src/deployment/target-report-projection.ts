import type { TargetDescribe } from './target-object-schema.js';
import type { ReportPathBinding } from './target-report-relationship.js';
import { findReportJoinFields } from './target-report-join-field.js';

export type TargetReportDescription = {
  attributes?: { reportType?: string };
  reportMetadata?: { reportType?: { type?: string } };
  reportTypeMetadata: {
    objects: Array<{ apiName: string }>;
    apiCustomReportTypeDetail: {
      apiName: string;
      objects: Array<{ entityApiName: string; foreignKeyField?: string; joinType?: string }>;
    };
    categories: Array<{
      columns: Record<
        string,
        {
          entityColumnName: string;
          fullyQualifiedName: string;
          isCustom?: boolean;
          isLookup?: boolean;
          dataType?: string;
          lookupParentEntity?: string;
        }
      >;
    }>;
  };
};
export type TargetReportDescribe = (name: string) => Promise<TargetReportDescription>;

// NetworkMember.MemberId identifies the member; CreatedById identifies the record's author.
// https://developer.salesforce.com/docs/platform/field-reference/references/field-reference/salesforce-field-reference-networkmember.html
const JUNCTION_MEMBER_FIELDS = new Map([['NetworkMember:NetworkMember-User:User', 'MemberId']]);

/** Report junctions can expose the related entity instead of the junction's own fields. */
export function createTargetReportProjection(
  describe: TargetDescribe,
  reportDescribe?: TargetReportDescribe
): (name: string, binding: ReportPathBinding) => Promise<ReportPathBinding> {
  const reports = new Map<string, Promise<TargetReportDescription | undefined>>();
  return async (name: string, binding: ReportPathBinding): Promise<ReportPathBinding> => {
    if (binding.status !== 'target-present' || binding.owners.length === 1) return binding;
    if (!reportDescribe) return { status: 'target-unknown' };
    let report = reports.get(name);
    if (!report) {
      report = reportDescribe(name).catch(() => undefined);
      reports.set(name, report);
    }
    const metadata = (await report)?.reportTypeMetadata;
    const detail = metadata?.apiCustomReportTypeDetail;
    if (
      detail?.apiName !== name ||
      !binding.owners.every((owner, index) => metadata?.objects?.[index]?.apiName === owner)
    )
      return { status: 'target-unknown' };
    if (!(await matchesReportJoins(binding, detail.objects, describe))) return { status: 'target-unknown' };
    const table = detail.objects[binding.owners.length - 1];
    if (table?.entityApiName === binding.schema.name) return binding;
    const alias = table?.entityApiName?.replaceAll('-', '_');
    const columns = metadata?.categories?.flatMap((category) => Object.entries(category.columns)) ?? [];
    const ids = columns.filter(([key, column]) => key === `${alias}.Id` && column.fullyQualifiedName === key);
    if (ids.length !== 1) return { status: ids.length > 1 ? 'ambiguous' : 'target-unknown' };
    const owner = /^([A-Za-z][\w]*)\.Id$/.exec(ids[0][1].entityColumnName)?.[1];
    if (!owner || owner.includes('__')) return { status: 'target-unknown' };
    return bindProjectedEntity(binding, owner, table.entityApiName, describe);
  };
}

export async function matchesReportJoins(
  binding: Extract<ReportPathBinding, { status: 'target-present' }>,
  tables: TargetReportDescription['reportTypeMetadata']['apiCustomReportTypeDetail']['objects'],
  describe: TargetDescribe
): Promise<boolean> {
  const matches = await Promise.all(
    binding.owners.slice(1).map(async (owner, index) => {
      const foreignKey = tables?.[index + 1]?.foreignKeyField;
      if (!foreignKey) return false;
      const schema = await describe(owner);
      const fields = schema ? findReportJoinFields(schema, foreignKey) : [];
      return fields?.length === 1 && binding.boundReferences.includes(`CustomField:${owner}.${fields[0].name}`);
    })
  );
  return matches.every(Boolean);
}

async function bindProjectedEntity(
  binding: Extract<ReportPathBinding, { status: 'target-present' }>,
  owner: string,
  projectionAlias: string,
  describe: TargetDescribe
): Promise<ReportPathBinding> {
  const memberField = JUNCTION_MEMBER_FIELDS.get(`${binding.schema.name}:${projectionAlias}:${owner}`);
  const links = binding.schema.fields.filter(
    (field) =>
      field.referenceTo?.length === 1 && field.referenceTo[0] === owner && (!memberField || field.name === memberField)
  );
  if (links.length !== 1) return { status: links.length > 1 ? 'ambiguous' : 'target-unknown' };
  if (links[0].name.includes('__')) return { status: 'target-unknown' };
  const schema = await describe(owner);
  if (schema?.name !== owner || !Array.isArray(schema.fields)) return { status: 'target-unknown' };
  return {
    status: 'target-present',
    schema,
    owners: [...binding.owners, owner],
    boundReferences: [
      ...binding.boundReferences,
      `CustomField:${binding.schema.name}.${links[0].name}`,
      `CustomObject:${owner}`,
    ],
  };
}
