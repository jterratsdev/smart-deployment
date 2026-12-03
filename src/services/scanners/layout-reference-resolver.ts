import type { LayoutFieldReference } from '../../parsers/layout-reference-analysis.js';
import type { LayoutButtonReference } from '../../parsers/layout-action-analysis.js';

// These special layout metadata names are not sObject API names.
const namedLayoutOwners = new Map([
  ['UserAlt', 'User'],
  ['CommunityMemberLayout', 'User'],
  ['CaseClose', 'Case'],
  ['LiveChatTranscriptActive', 'LiveChatTranscript'],
  ['LiveChatTranscriptWaiting', 'LiveChatTranscript'],
]);

export function layoutOwnerReference(layoutObject: string): string {
  return namedLayoutOwners.get(layoutObject) ?? layoutObject;
}

function relatedListField(list: string): { owner: string; field: string } | undefined {
  const match = /^([A-Za-z][A-Za-z0-9_]*)\.([A-Za-z][A-Za-z0-9_]*__c)$/.exec(list);
  return match ? { owner: match[1], field: match[2] } : undefined;
}

export function layoutWebLinkReference(objectName: string, link: string): string {
  if (link.includes(':')) return link;
  return `WebLink:${link.includes('.') ? link : `${objectName}.${link}`}`;
}

export function layoutButtonReference(owner: string, reference: LayoutButtonReference): string {
  if (reference.button.includes(':') || reference.button.includes('.') || reference.scope === 'owner') {
    return layoutWebLinkReference(owner, reference.button);
  }
  if (reference.scope === 'related-list') {
    const relationship = relatedListField(reference.relatedList);
    return relationship
      ? layoutWebLinkReference(relationship.owner, reference.button)
      : `LayoutRelatedListButton:${owner}:${reference.relatedList}:${reference.button}`;
  }
  return `LayoutButton:${owner}:${reference.context}:${reference.button}`;
}

export function layoutRelatedListReference(owner: string, list: string): string | undefined {
  const relationship = relatedListField(list);
  if (relationship) return `CustomField:${relationship.owner}.${relationship.field}`;
  return list.includes('__') ? `LayoutRelatedList:${owner}:${list}` : undefined;
}

export function layoutFieldReference(owner: string, reference: LayoutFieldReference): string | undefined {
  if (reference.scope === 'owner') {
    return `CustomField:${reference.field.includes('.') ? reference.field : `${owner}.${reference.field}`}`;
  }
  const relationship = relatedListField(reference.relatedList);
  // Standard columns are display aliases; dotted columns may traverse junction relationships.
  if (relationship && /^[A-Za-z][A-Za-z0-9_]*__c$/.test(reference.field)) {
    return `CustomField:${relationship.owner}.${reference.field}`;
  }
  return reference.field.includes('__')
    ? `LayoutRelatedListColumn:${owner}:${reference.relatedList}:${reference.field}`
    : undefined;
}
