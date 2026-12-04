import type { TargetDescribe } from './target-object-schema.js';

export type SchemaFieldBinding =
  | { status: 'target-present'; boundReferences: string[] }
  | { status: 'target-unknown' | 'ambiguous' };

/** Exact describe paths only: no report aliases, virtual fields or polymorphic-target guesses. */
export async function bindSchemaFieldPath(
  owner: string,
  path: string,
  describe: TargetDescribe
): Promise<SchemaFieldBinding> {
  const unknown: SchemaFieldBinding = { status: 'target-unknown' };
  if (!/^[A-Za-z]\w*(?:\.[A-Za-z]\w*)*$/.test(path)) return unknown;
  const schema = await describe(owner);
  if (schema?.name !== owner) return unknown;
  const [name, ...rest] = path.split('.');
  const fields = schema.fields.filter((field) => (rest.length ? field.relationshipName === name : field.name === name));
  if (fields.length !== 1) return fields.length ? { status: 'ambiguous' } : unknown;
  const field = fields[0];
  const references = [`CustomObject:${owner}`, `CustomField:${owner}.${field.name}`];
  if (rest.length) {
    if (field.referenceTo?.length !== 1) return unknown;
    const child = await bindSchemaFieldPath(field.referenceTo[0], rest.join('.'), describe);
    return child.status === 'target-present'
      ? { status: child.status, boundReferences: [...references, ...child.boundReferences] }
      : child;
  }
  if (field.compoundFieldName) {
    const parents = schema.fields.filter((parent) => parent.name === field.compoundFieldName);
    if (parents.length !== 1) return parents.length ? { status: 'ambiguous' } : unknown;
    references.push(`CustomField:${owner}.${parents[0].name}`);
  }
  return { status: 'target-present', boundReferences: references };
}
