import type { TargetDescribe, TargetObjectDescription } from './target-object-schema.js';

export type ReportFieldBinding =
  | { status: 'target-present'; boundReferences: string[]; owners: string[] }
  | { status: 'target-unknown' | 'ambiguous' };

// Activity is a metadata supertype; these Analytics columns belong to concrete records in the API.
// https://developer.salesforce.com/docs/platform/object-reference/references/standard-objects/object-task.html
const ACTIVITY_COLUMNS = new Map<string, { owners: readonly string[]; field: string }>([
  ['CreatedDate', { owners: ['Task', 'Event'], field: 'CreatedDate' }],
  ['DurationInMinutes', { owners: ['Event'], field: 'DurationInMinutes' }],
  ['CreatedBy.Name', { owners: ['Task', 'Event'], field: 'CreatedBy.Name' }],
  ['Account.Name', { owners: ['Task', 'Event'], field: 'Account.Name' }],
  ['Subject', { owners: ['Task', 'Event'], field: 'Subject' }],
  ['ActivityDate', { owners: ['Task', 'Event'], field: 'ActivityDate' }],
  ['ActivityType', { owners: ['Task', 'Event'], field: 'Type' }],
  ['Priority', { owners: ['Task'], field: 'Priority' }],
  ['Status', { owners: ['Task'], field: 'Status' }],
  ['Owner.Name', { owners: ['Task', 'Event'], field: 'Owner.Name' }],
  ['Owner.Alias', { owners: ['Task', 'Event'], field: 'Owner.Alias' }],
  ['Owner.UserRole.Name', { owners: ['Task', 'Event'], field: 'Owner.UserRole.Name' }],
]);

const activityLookups = new Map([
  ['Owner.Name', { entity: 'Owner.Name', key: 'OwnerId' }],
  ['Owner.Alias', { entity: 'Owner.Alias', key: 'OwnerId' }],
  ['Owner.UserRole.Name', { entity: 'UserRole.Name', key: 'OwnerId' }],
  ['CreatedBy.Name', { entity: 'User.Name', key: 'CreatedById' }],
  ['Account.Name', { entity: 'Account.Name', key: 'AccountId' }],
]);

const reportChildren = new Map([
  ['Campaign.CampaignMember', 'CampaignMembers'],
  ['Opportunity.OpportunityHistory', 'OpportunityHistories'],
  ['Opportunity.OpportunityLineItem', 'OpportunityLineItems'],
  ['Opportunity.Partner', 'Partners'],
]);

const PARTNER_TITLE_OBJECTS = new Set(['PartnerMarketingBudget', 'PartnerFundRequest', 'PartnerFundClaim']);

/** Analytics exposes these standard Title name fields as Name. */
export function getReportNameAliasFields(schema: TargetObjectDescription): TargetObjectDescription['fields'] {
  if (!PARTNER_TITLE_OBJECTS.has(schema.name)) return [];
  const names = schema.fields.filter((field) => field.nameField === true);
  return names.length === 1 && names[0].name !== 'Title' ? [] : names;
}

export async function bindReportFieldPath(
  path: string | undefined,
  entityColumn: string | undefined,
  describe: TargetDescribe
): Promise<ReportFieldBinding> {
  if (!path || !/^[A-Za-z][\w]*(?:\.[A-Za-z][\w]*)+$/.test(path) || !entityColumn) return { status: 'target-unknown' };
  const [owner, ...fields] = path.split('.');
  const fieldPath = fields.join('.');
  const activityEntity = activityLookups.get(fieldPath)?.entity ?? path;
  if (
    owner === 'Activity' &&
    activityEntity === entityColumn &&
    (ACTIVITY_COLUMNS.has(fieldPath) || /^[A-Za-z]\w*__c$/.test(fieldPath))
  )
    return bindActivityColumn(fieldPath, describe);
  return followFieldPath(owner, fields, entityColumn, describe);
}

async function bindActivityColumn(field: string, describe: TargetDescribe): Promise<ReportFieldBinding> {
  const { owners, field: concreteField } = ACTIVITY_COLUMNS.get(field) ?? { owners: ['Task', 'Event'], field };
  const bindings = await Promise.all(
    owners.map((owner) =>
      followFieldPath(
        owner,
        concreteField.split('.'),
        activityLookups.get(concreteField)?.entity ?? `${owner}.${concreteField}`,
        describe
      )
    )
  );
  if (bindings.some((binding) => binding.status === 'ambiguous')) return { status: 'ambiguous' };
  if (bindings.some((binding) => binding.status !== 'target-present')) return { status: 'target-unknown' };
  return {
    status: 'target-present',
    owners: [...new Set(bindings.flatMap((binding) => (binding.status === 'target-present' ? binding.owners : [])))],
    boundReferences: [
      ...new Set([
        'CustomObject:Activity',
        `CustomField:Activity.${activityLookups.get(field)?.key ?? field}`,
        ...bindings.flatMap((binding) => (binding.status === 'target-present' ? binding.boundReferences : [])),
      ]),
    ],
  };
}

async function followFieldPath(
  owner: string,
  fields: string[],
  entityColumn: string,
  describe: TargetDescribe
): Promise<ReportFieldBinding> {
  const schema = await describe(owner);
  if (schema?.name !== owner || !Array.isArray(schema.fields)) return { status: 'target-unknown' };
  if (fields.length === 1) return bindTerminalField(schema, fields[0], entityColumn);
  const contact = owner === 'Opportunity' && fields.join('.') === 'Contact.Name' && entityColumn === 'Contact.Name';
  const links = schema.fields.filter(
    (field) =>
      field.relationshipName === fields[0] ||
      (field.name === fields[0] && field.name.endsWith('__c')) ||
      (contact && !field.relationshipName && field.name === 'ContactId' && field.referenceTo?.[0] === 'Contact')
  );
  if (links.length === 0) return bindChildField(schema, fields, entityColumn, describe);
  if (links.length !== 1) return { status: links.length > 1 ? 'ambiguous' : 'target-unknown' };
  const link = links[0];
  if (link.name === 'OwnerId' && ownerColumns.get(fields.join('.')) === entityColumn && link.referenceTo?.length === 2)
    return bindOwnerColumn(owner, link.referenceTo, fields.slice(1), describe);
  const isCustomFieldPath =
    link.name.endsWith('__c') && link.name === fields[0] && entityColumn === `${owner}.${fields.join('.')}`;
  if (
    (link.name.includes('__') && !isCustomFieldPath) ||
    link.referenceTo?.length !== 1 ||
    !/^[A-Za-z][\w]*$/.test(link.referenceTo[0])
  )
    return { status: 'target-unknown' };
  const terminalEntity = isCustomFieldPath ? `${link.referenceTo[0]}.${fields.slice(1).join('.')}` : entityColumn;
  const child = await followFieldPath(link.referenceTo[0], fields.slice(1), terminalEntity, describe);
  if (child.status !== 'target-present') return child;
  return {
    status: 'target-present',
    owners: [owner, ...child.owners],
    boundReferences: [`CustomObject:${owner}`, `CustomField:${owner}.${link.name}`, ...child.boundReferences],
  };
}

function matchesChildPath(
  parent: string,
  child: NonNullable<TargetObjectDescription['childRelationships']>[number],
  fields: string[],
  entityColumn: string
): boolean {
  const expected = reportChildren.get(parent + '.' + child.childSObject);
  if (expected) return child.relationshipName === expected && child.field === parent + 'Id';
  return !child.relationshipName && fields.length === 2 && entityColumn === fields.join('.');
}

async function bindChildField(
  parent: TargetObjectDescription,
  fields: string[],
  entityColumn: string,
  describe: TargetDescribe
): Promise<ReportFieldBinding> {
  const unknown: ReportFieldBinding = { status: 'target-unknown' };
  if (fields.length < 2 || [parent.name, fields[0]].some((name) => name.includes('__'))) return unknown;
  const children = parent.childRelationships?.filter((child) => child.childSObject === fields[0]) ?? [];
  if (children.length > 1) return { status: 'ambiguous' };
  const child = children[0];
  if (!child || !/^[A-Za-z][\w]*$/.test(child.field) || child.field.includes('__')) return unknown;
  if (!matchesChildPath(parent.name, child, fields, entityColumn)) return unknown;
  const schema = await describe(child.childSObject);
  if (schema?.name !== child.childSObject || !Array.isArray(schema.fields)) return unknown;
  const keys = schema.fields.filter((field) => field.name === child.field);
  if (keys.length > 1) return { status: 'ambiguous' };
  if (keys.length !== 1 || keys[0].referenceTo?.length !== 1 || keys[0].referenceTo[0] !== parent.name) return unknown;
  if (child.relationshipName && keys[0].relationshipName !== parent.name) return unknown;
  const terminal = await followFieldPath(schema.name, fields.slice(1), entityColumn, describe);
  if (terminal.status !== 'target-present') return terminal;
  return {
    ...terminal,
    owners: [parent.name, ...terminal.owners],
    boundReferences: [
      `CustomObject:${parent.name}`,
      `CustomField:${schema.name}.${child.field}`,
      ...terminal.boundReferences,
    ],
  };
}

const ownerColumns = new Map([
  ['Owner.Name', 'Owner.Name'],
  ['Owner.Alias', 'Owner.Alias'],
  ['Owner.UserRole.Name', 'UserRole.Name'],
  ['Owner.UserRole.RollupDescription', 'UserRole.RollupDescription'],
]);

async function bindOwnerColumn(
  owner: string,
  targets: string[],
  fields: string[],
  describe: TargetDescribe
): Promise<ReportFieldBinding> {
  // Event owners can be public calendars; Task/Case queue owners are Groups.
  const otherOwner = owner === 'Event' ? 'Calendar' : 'Group';
  if (!targets.includes('User') || !targets.includes(otherOwner)) return { status: 'target-unknown' };
  const bindings = await Promise.all(
    targets.map((target) => {
      if (target !== 'User') return followFieldPath(target, ['Name'], target + '.Name', describe);
      return followFieldPath(target, fields, fields.length === 1 ? 'User.' + fields[0] : fields.join('.'), describe);
    })
  );
  if (bindings.some((binding) => binding.status === 'ambiguous')) return { status: 'ambiguous' };
  if (bindings.some((binding) => binding.status !== 'target-present')) return { status: 'target-unknown' };
  return {
    status: 'target-present',
    owners: [owner, ...bindings.flatMap((binding) => (binding.status === 'target-present' ? binding.owners : []))],
    boundReferences: [
      `CustomObject:${owner}`,
      `CustomField:${owner}.OwnerId`,
      ...bindings.flatMap((binding) => (binding.status === 'target-present' ? binding.boundReferences : [])),
    ],
  };
}

function bindTerminalField(schema: TargetObjectDescription, name: string, entityColumn: string): ReportFieldBinding {
  const exact = schema.fields.filter((field) => field.name === name);
  const matches = exact.length === 0 && name === 'Name' ? getReportNameAliasFields(schema) : exact;
  if (matches.length !== 1) return { status: matches.length > 1 ? 'ambiguous' : 'target-unknown' };
  const field = matches[0];
  const isCompound = Boolean(field.compoundFieldName && entityColumn === `${schema.name}.${field.compoundFieldName}`);
  const isNameAlias = name === 'Name' && field.name === 'Title' && entityColumn === `${schema.name}.Name`;
  if (
    entityColumn !== `${schema.name}.${field.name}` &&
    !(field.relationshipName && entityColumn === `${schema.name}.${field.relationshipName}`) &&
    !isCompound &&
    !isNameAlias
  )
    return { status: 'target-unknown' };
  const isCustomComponent = field.name.endsWith('__s') && field.compoundFieldName?.endsWith('__c');
  if (field.name.includes('__') && !field.name.endsWith('__c') && !isCustomComponent)
    return { status: 'target-unknown' };
  const references = [`CustomObject:${schema.name}`, `CustomField:${schema.name}.${field.name}`];
  if (field.compoundFieldName) {
    const parents = schema.fields.filter((parent) => parent.name === field.compoundFieldName);
    if (parents.length !== 1) return { status: parents.length > 1 ? 'ambiguous' : 'target-unknown' };
    references.push(`CustomField:${schema.name}.${parents[0].name}`);
  }
  return { status: 'target-present', owners: [schema.name], boundReferences: [...new Set(references)] };
}
