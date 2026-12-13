import type { TargetDescribe, TargetObjectDescription } from './target-object-schema.js';
import { bindSchemaFieldPath, type SchemaFieldBinding } from './target-schema-field-path.js';

function hasStringField(schema: TargetObjectDescription | undefined, owner: string, name: string): boolean {
  const fields = schema?.name === owner ? schema.fields.filter((field) => field.name === name) : [];
  return fields.length === 1 && fields[0].type === 'string';
}

/** Native NameOrAlias is a display projection, not a field to deploy on either owner type. */
export async function bindListViewOwnerColumn(owner: string, describe: TargetDescribe): Promise<SchemaFieldBinding> {
  const unknown: SchemaFieldBinding = { status: 'target-unknown' };
  const schema = await describe(owner);
  if (schema?.name !== owner) return unknown;
  const fields = schema.fields.filter((field) => field.relationshipName === 'Owner');
  if (fields.length !== 1) return unknown;
  const lookup = fields[0];
  if (
    lookup.name !== 'OwnerId' ||
    lookup.type !== 'reference' ||
    lookup.namePointing !== true ||
    lookup.referenceTo?.length !== 2 ||
    !lookup.referenceTo.includes('User') ||
    !lookup.referenceTo.includes('Group')
  )
    return unknown;
  if (!hasStringField(await describe('Name'), 'Name', 'NameOrAlias')) return unknown;
  const root = await bindSchemaFieldPath(owner, lookup.name, describe);
  if (root.status !== 'target-present') return root;
  const references = [...root.boundReferences];
  // Keep a conservative union; no guess about which owner type a record has.
  for (const [target, field] of [
    ['User', 'Alias'],
    ['User', 'Name'],
    ['Group', 'Name'],
  ]) {
    if (!hasStringField(await describe(target), target, field)) return unknown;
    const binding = await bindSchemaFieldPath(target, field, describe);
    if (binding.status !== 'target-present') return binding;
    references.push(...binding.boundReferences);
  }
  return { status: 'target-present', boundReferences: [...new Set(references)] };
}
