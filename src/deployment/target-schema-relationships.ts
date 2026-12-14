import type { TargetDescribe, TargetObjectDescription } from './target-object-schema.js';

type Field = TargetObjectDescription['fields'][number];
type Child = NonNullable<TargetObjectDescription['childRelationships']>[number];
type ChildBinding =
  | { status: 'target-present'; schema: TargetObjectDescription; key: Field }
  | { status: 'ambiguous' | 'target-unknown' };

export function isUnnamedLookup(field: Field, name: string): boolean {
  return (
    !field.relationshipName &&
    field.name === name + 'Id' &&
    field.referenceTo?.length === 1 &&
    field.referenceTo[0] === name
  );
}

export function findJoinFields(schema: TargetObjectDescription, name: string): Field[] {
  const exact = schema.fields.filter((field) => field.name === name || field.relationshipName === name);
  return exact.length ? exact : schema.fields.filter((field) => isUnnamedLookup(field, name));
}

/** The inverse field must confirm the edge advertised by the parent's describe. */
export async function verifyChildRelationship(
  parent: string,
  edges: Child[],
  describe: TargetDescribe
): Promise<ChildBinding> {
  const unknown: ChildBinding = { status: 'target-unknown' };
  if (edges.length > 1) return { status: 'ambiguous' };
  const edge = edges[0];
  if (!edge || ![parent, edge.childSObject, edge.field].every((name) => /^[A-Za-z]\w*$/.test(name))) return unknown;
  const schema = await describe(edge.childSObject);
  if (schema?.name !== edge.childSObject || !Array.isArray(schema.fields)) return unknown;
  const keys = schema.fields.filter((field) => field.name === edge.field);
  if (keys.length > 1) return { status: 'ambiguous' };
  const key = keys[0];
  if (!key || key.referenceTo?.length !== 1 || key.referenceTo[0] !== parent) return unknown;
  return { status: 'target-present', schema, key };
}
