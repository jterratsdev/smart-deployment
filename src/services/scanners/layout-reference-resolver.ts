import type { LayoutFieldReference } from '../../parsers/layout-reference-analysis.js';

function relatedListField(list: string): { owner: string; field: string } | undefined {
  const match = /^([A-Za-z][A-Za-z0-9_]*)\.([A-Za-z][A-Za-z0-9_]*__c)$/.exec(list);
  return match ? { owner: match[1], field: match[2] } : undefined;
}

export function layoutRelatedListReference(list: string): string {
  const relationship = relatedListField(list);
  return relationship ? `CustomField:${relationship.owner}.${relationship.field}` : list;
}

export function layoutFieldReference(owner: string, reference: LayoutFieldReference): string {
  if (reference.scope === 'owner') {
    return `CustomField:${reference.field.includes('.') ? reference.field : `${owner}.${reference.field}`}`;
  }
  const relationship = relatedListField(reference.relatedList);
  // Standard columns are display aliases; dotted columns may traverse junction relationships.
  if (relationship && /^[A-Za-z][A-Za-z0-9_]*__c$/.test(reference.field)) {
    return `CustomField:${relationship.owner}.${reference.field}`;
  }
  return reference.field;
}
