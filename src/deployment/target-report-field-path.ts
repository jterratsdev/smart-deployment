import type { TargetDescribe } from './target-object-schema.js';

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
  if (fields.length === 1) {
    const matches = schema.fields.filter((field) => field.name === fields[0]);
    if (matches.length !== 1) return { status: matches.length > 1 ? 'ambiguous' : 'target-unknown' };
    const field = matches[0];
    if (
      entityColumn !== `${owner}.${field.name}` &&
      !(field.relationshipName && entityColumn === `${owner}.${field.relationshipName}`)
    )
      return { status: 'target-unknown' };
    if (field.name.includes('__') && !field.name.endsWith('__c')) return { status: 'target-unknown' };
    return {
      status: 'target-present',
      owners: [owner],
      boundReferences: [`CustomObject:${owner}`, `CustomField:${owner}.${field.name}`],
    };
  }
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
