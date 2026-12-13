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
  return bindDerivedColumn(key, schema, describe);
}

async function bindCaseOpen(
  schema: TargetReportSchemaDescription,
  describe: TargetDescribe
): Promise<ReportFieldBinding> {
  const unknown: ReportFieldBinding = { status: 'target-unknown' };
  if (!matchesType(schema, ['CaseList', 'CaseHistory'])) return unknown;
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
    !matchesType(schema, ['Activity', 'OpportunityActivity']) ||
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

function matchesType(schema: TargetReportSchemaDescription, types: string[]): boolean {
  const type = schema.attributes?.reportType;
  return !!type && types.includes(type) && schema.reportMetadata?.reportType?.type === type;
}

type DerivedColumn = {
  types: string[];
  key: string;
  dataType: string;
  root: [string, string];
  inputs: Array<[string, string]>;
  fields?: string[];
};
const opportunity: [string, string] = ['OPPORTUNITY_ID', 'Opportunity.Id'];
const activity: [string, string] = ['ACTIVITY_ID', 'Activity.Id'];
const rules: DerivedColumn[] = [
  {
    types: ['Opportunity', 'OpportunityCampaign'],
    key: 'AGE',
    dataType: 'double',
    root: opportunity,
    inputs: [
      ['CREATED_DATE', 'Opportunity.CreatedDate'],
      ['CLOSED', 'Opportunity.IsClosed'],
      ['CLOSE_DATE', 'Opportunity.CloseDate'],
    ],
  },
  {
    types: ['Opportunity'],
    key: 'STAGE_DURATION',
    dataType: 'double',
    root: opportunity,
    inputs: [
      ['STAGE_NAME', 'Opportunity.StageName'],
      ['CREATED_DATE', 'Opportunity.CreatedDate'],
    ],
    fields: ['Opportunity.LastStageChangeDate'],
  },
  {
    types: ['Opportunity'],
    key: 'CLOSE_MONTH',
    dataType: 'date',
    root: opportunity,
    inputs: [['CLOSE_DATE', 'Opportunity.CloseDate']],
  },
  {
    types: ['LeadList'],
    key: 'CREATED_MONTH',
    dataType: 'date',
    root: ['LEAD_ID', 'Lead.Id'],
    inputs: [['CREATED_DATE', 'Lead.CreatedDate']],
  },
  {
    types: ['CaseList'],
    key: 'AGE',
    dataType: 'double',
    root: ['CASE_ID', 'Case.Id'],
    inputs: [
      ['CREATED_DATE', 'Case.CreatedDate'],
      ['CLOSED_DATE', 'Case.ClosedDate'],
      ['CLOSED', 'Case.IsClosed'],
    ],
  },
  {
    types: ['Activity'],
    key: 'DURATIONHOURS',
    dataType: 'double',
    root: activity,
    inputs: [['DURATION', 'Activity.DurationInMinutes']],
  },
  {
    types: ['Activity', 'OpportunityActivity'],
    key: 'CLOSED',
    dataType: 'boolean',
    root: activity,
    inputs: [
      ['STATUS', 'Activity.Status'],
      ['DUE_DATE', 'Activity.ActivityDate'],
    ],
    fields: ['Task.IsClosed'],
  },
];

async function bindDerivedColumn(
  key: string,
  schema: TargetReportSchemaDescription,
  describe: TargetDescribe
): Promise<ReportFieldBinding> {
  const unknown: ReportFieldBinding = { status: 'target-unknown' };
  const rule = rules.find((r) => r.key === key && matchesType(schema, r.types));
  const metadata = schema.reportTypeMetadata;
  if (
    !rule ||
    metadata?.objectRelationships?.length !== 1 ||
    metadata.objectRelationships[0].primaryEntityField !== rule.root[0]
  )
    return unknown;
  const columns = metadata.categories?.flatMap((c) => Object.entries(c.columns)) ?? [];
  const unique = (name: string): (typeof columns)[number][1] | undefined => {
    const matches = columns.filter(([k]) => k === name);
    return matches.length === 1 ? matches[0][1] : undefined;
  };
  const column = unique(key);
  if (
    column?.dataType !== rule.dataType ||
    column.isCustom !== false ||
    column.isLookup !== false ||
    column.entityColumnName !== undefined ||
    column.fullyQualifiedName !== undefined
  )
    return unknown;
  const sources = [rule.root, ...rule.inputs];
  for (const [name, path] of sources) {
    const input = unique(name);
    if (input?.entityColumnName !== path || input.fullyQualifiedName !== path) return unknown;
  }
  const paths = [...sources.map(([, path]) => path), ...(rule.fields ?? [])];
  const bindings = await Promise.all(
    paths.map((path) =>
      path === 'Activity.Id' ? bindActivityKind(schema, describe) : bindReportFieldPath(path, path, describe)
    )
  );
  if (bindings.some((b) => b.status === 'ambiguous')) return { status: 'ambiguous' };
  const owners = new Set<string>();
  const references = new Set<string>();
  for (const binding of bindings) {
    if (binding.status !== 'target-present') return unknown;
    for (const owner of binding.owners) owners.add(owner);
    for (const ref of binding.boundReferences) references.add(ref);
  }
  return { status: 'target-present', owners: [...owners], boundReferences: [...references] };
}
