import type { TargetObjectDescription } from './target-object-schema.js';

export type ListViewValueBinding = { alias: string; field: string; sourceValue: string; predicateValue: string };
const orderStatusCodes = new Map([
  ['D', 'Draft'],
  ['A', 'Activated'],
]);

/** Confirmed Metadata API code and REST predicate pair; labels are not API values. */
export function listViewValueBindings(schema: TargetObjectDescription | undefined): ListViewValueBinding[] {
  if (schema?.name !== 'Order') return [];
  const fields = schema.fields.filter((field) => field.name === 'StatusCode');
  if (fields.length !== 1 || fields[0].type !== 'picklist') return [];
  return [...orderStatusCodes].flatMap(([sourceValue, apiValue]) => {
    const values = fields[0].picklistValues?.filter((value) => value.value === apiValue);
    if (values?.length !== 1 || !values[0].active) return [];
    return [{ alias: 'ORDERS.STATUS_CODE', field: 'StatusCode', sourceValue, predicateValue: `'${apiValue}'` }];
  });
}
