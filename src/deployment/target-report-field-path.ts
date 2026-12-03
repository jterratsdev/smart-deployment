import type { TargetDescribe, TargetObjectDescription } from './target-object-schema.js';

export type ReportFieldBinding =
  | { status: 'target-present'; boundReferences: string[]; owners: string[] }
  | { status: 'target-unknown' | 'ambiguous' };

export async function bindReportFieldPath(
  path: string | undefined,
  entityColumn: string | undefined,
  describe: TargetDescribe
): Promise<ReportFieldBinding> {
  if (!path || !/^[A-Za-z][\w]*(?:\.[A-Za-z][\w]*)+$/.test(path) || !entityColumn) return { status: 'target-unknown' };
  const [owner, ...fields] = path.split('.');
  return followFieldPath(owner, fields, entityColumn, describe);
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
  const links = schema.fields.filter((field) => field.relationshipName === fields[0]);
  if (links.length !== 1) return { status: links.length > 1 ? 'ambiguous' : 'target-unknown' };
  const link = links[0];
  if (link.name.includes('__') || link.referenceTo?.length !== 1 || !/^[A-Za-z][\w]*$/.test(link.referenceTo[0]))
    return { status: 'target-unknown' };
  const child = await followFieldPath(link.referenceTo[0], fields.slice(1), entityColumn, describe);
  if (child.status !== 'target-present') return child;
  return {
    status: 'target-present',
    owners: [owner, ...child.owners],
    boundReferences: [`CustomObject:${owner}`, `CustomField:${owner}.${link.name}`, ...child.boundReferences],
  };
}

function bindTerminalField(schema: TargetObjectDescription, name: string, entityColumn: string): ReportFieldBinding {
  const matches = schema.fields.filter((field) => field.name === name);
  if (matches.length !== 1) return { status: matches.length > 1 ? 'ambiguous' : 'target-unknown' };
  const field = matches[0];
  const isCompound = Boolean(field.compoundFieldName && entityColumn === `${schema.name}.${field.compoundFieldName}`);
  if (
    entityColumn !== `${schema.name}.${field.name}` &&
    !(field.relationshipName && entityColumn === `${schema.name}.${field.relationshipName}`) &&
    !isCompound
  )
    return { status: 'target-unknown' };
  if (field.name.includes('__') && !field.name.endsWith('__c')) return { status: 'target-unknown' };
  const references = [`CustomObject:${schema.name}`, `CustomField:${schema.name}.${field.name}`];
  if (isCompound) {
    const parents = schema.fields.filter((parent) => parent.name === field.compoundFieldName);
    if (parents.length !== 1) return { status: parents.length > 1 ? 'ambiguous' : 'target-unknown' };
    references.push(`CustomField:${schema.name}.${parents[0].name}`);
  }
  return { status: 'target-present', owners: [schema.name], boundReferences: [...new Set(references)] };
}
