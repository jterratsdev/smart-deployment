import type { TargetObjectDescription } from './target-object-schema.js';

export type ListViewValueBinding = { alias: string; field: string; sourceValue: string; predicateValue: string };
const statusBindings = [
  {
    owner: 'Order',
    alias: 'ORDERS.STATUS_CODE',
    field: 'StatusCode',
    codes: [
      ['D', 'Draft'],
      ['A', 'Activated'],
    ],
  },
  {
    owner: 'Contract',
    alias: 'CONTRACT.STATUS_CODE',
    field: 'StatusCode',
    codes: [
      ['D', 'Draft'],
      ['P', 'InApproval'],
      ['A', 'Activated'],
    ],
  },
  {
    owner: 'Knowledge__kav',
    alias: 'PUBLISH_STATUS',
    field: 'PublishStatus',
    codes: [
      ['1', 'Draft'],
      ['2', 'Online'],
      ['3', 'Archived'],
    ],
  },
];

/** Confirmed Metadata API code and REST predicate pair; labels are not API values. */
export function listViewValueBindings(schema: TargetObjectDescription | undefined): ListViewValueBinding[] {
  const binding = statusBindings.find((entry) => entry.owner === schema?.name);
  if (!schema || !binding) return [];
  const fields = schema.fields.filter((field) => field.name === binding.field);
  if (fields.length !== 1 || fields[0].type !== 'picklist') return [];
  return binding.codes.flatMap(([sourceValue, apiValue]) => {
    const values = fields[0].picklistValues?.filter((value) => value.value === apiValue);
    if (values?.length !== 1 || !values[0].active) return [];
    return [{ alias: binding.alias, field: binding.field, sourceValue, predicateValue: `'${apiValue}'` }];
  });
}
