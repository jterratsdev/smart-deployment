import type { LayoutMetadata } from '../types/salesforce/layout.js';
import { normalizeArray, uniqueDefinedStrings } from './parser-utils.js';

export type LayoutButtonReference =
  | { button: string; scope: 'owner' }
  | { button: string; scope: 'related-list'; relatedList: string }
  | { button: string; scope: 'unresolved'; context: string };

export type LayoutActionAnalysis = {
  customButtons: string[];
  buttonReferences: LayoutButtonReference[];
  quickActions: string[];
};

export function analyzeLayoutActions(metadata: LayoutMetadata): LayoutActionAnalysis {
  const buttonReferences = extractButtonReferences(metadata);
  return {
    customButtons: uniqueDefinedStrings(buttonReferences.map((reference) => reference.button)),
    buttonReferences,
    quickActions: extractQuickActions(metadata),
  };
}

function extractButtonReferences(metadata: LayoutMetadata): LayoutButtonReference[] {
  const references: LayoutButtonReference[] = normalizeArray(metadata.customButtons).map((button) => ({
    button,
    scope: 'owner',
  }));

  const relatedLists = normalizeArray(metadata.relatedLists);
  for (const relatedList of relatedLists) {
    for (const button of normalizeArray(relatedList.customButtons)) {
      references.push({ button, scope: 'related-list', relatedList: relatedList.relatedList ?? '' });
    }
  }

  const actionItems = normalizeArray(metadata.platformActionList?.platformActionListItems);
  for (const item of actionItems) {
    if (item.actionType === 'CustomButton') {
      references.push(platformButtonReference(item.actionName, metadata.platformActionList));
    }
  }

  return [
    ...new Map(
      references.filter((reference) => reference.button).map((reference) => [JSON.stringify(reference), reference])
    ).values(),
  ];
}

function platformButtonReference(
  button: string,
  actionList: LayoutMetadata['platformActionList']
): LayoutButtonReference {
  const context = actionList?.actionListContext ?? '';
  if (context === 'Record' || context === 'RecordEdit') return { button, scope: 'owner' };
  if (context === 'RelatedList' && actionList?.relatedSourceEntity?.trim()) {
    return { button, scope: 'related-list', relatedList: actionList.relatedSourceEntity };
  }
  return { button, scope: 'unresolved', context };
}

function extractQuickActions(metadata: LayoutMetadata): string[] {
  const quickActions: string[] = [];

  const quickActionItems = normalizeArray(metadata.quickActionList?.quickActionListItems);
  quickActions.push(...quickActionItems.map((item) => item.quickActionName));

  const actionItems = normalizeArray(metadata.platformActionList?.platformActionListItems);
  for (const item of actionItems) {
    if (item.actionType === 'QuickAction') {
      quickActions.push(item.actionName);
    }
  }

  return uniqueDefinedStrings(quickActions);
}
