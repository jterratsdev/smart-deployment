import type { FeedLayout, LayoutItem, LayoutMetadata, LayoutSection } from '../types/salesforce/layout.js';
import type { LayoutSectionAnalysis } from './layout-section-analysis.js';
import { normalizeArray, uniqueDefinedStrings } from './parser-utils.js';

export type LayoutReferenceAnalysis = {
  fields: string[];
  fieldReferences: LayoutFieldReference[];
  visualforcePages: string[];
  canvasApps: string[];
  customLinks: string[];
};

export type LayoutFieldReference =
  | { field: string; scope: 'owner' }
  | { field: string; scope: 'related-list'; relatedList: string };

export function analyzeLayoutReferences(
  metadata: LayoutMetadata,
  sectionAnalysis: LayoutSectionAnalysis
): LayoutReferenceAnalysis {
  const sectionItems = collectSectionItems(sectionAnalysis.layoutSections);
  const relatedContentItems = normalizeArray(metadata.relatedContent?.relatedContentItems).map(
    (item) => item.layoutItem
  );
  const ownerFields = extractFields(metadata, sectionItems, relatedContentItems);

  return {
    fields: uniqueDefinedStrings([
      ...ownerFields,
      ...normalizeArray(metadata.relatedLists).flatMap((list) => normalizeArray(list.fields)),
    ]),
    fieldReferences: [
      ...ownerFields.map((field) => ({
        field,
        scope: 'owner' as const,
      })),
      ...normalizeArray(metadata.relatedLists).flatMap((list) =>
        uniqueDefinedStrings(normalizeArray(list.fields)).map((field) => ({
          field,
          scope: 'related-list' as const,
          relatedList: list.relatedList,
        }))
      ),
    ],
    visualforcePages: extractVisualforcePages(metadata, sectionItems, relatedContentItems),
    canvasApps: extractCanvasApps(metadata, sectionItems, relatedContentItems),
    customLinks: extractCustomLinks(metadata, sectionItems, relatedContentItems),
  };
}

function collectSectionItems(sections: LayoutSection[]): LayoutItem[] {
  const items: LayoutItem[] = [];

  for (const section of sections) {
    const columns = normalizeArray(section.layoutColumns);
    for (const column of columns) {
      items.push(...normalizeArray(column.layoutItems));
    }
  }

  return items;
}

function extractFields(
  metadata: LayoutMetadata,
  sectionItems: LayoutItem[],
  relatedContentItems: LayoutItem[]
): string[] {
  const fields = sectionItems.map((item) => item.field);

  fields.push(...normalizeArray(metadata.miniLayout?.fields));
  // Layout.relatedObjects names foreign-key fields on the owning object.
  fields.push(...normalizeArray(metadata.relatedObjects));

  const summaryItems = normalizeArray(metadata.summaryLayout?.summaryLayoutItems);
  for (const item of summaryItems) {
    fields.push(item.field);
  }

  fields.push(...normalizeArray(metadata.multilineLayoutFields));
  fields.push(...relatedContentItems.map((item) => item.field));

  return uniqueDefinedStrings(fields);
}

function extractVisualforcePages(
  metadata: LayoutMetadata,
  sectionItems: LayoutItem[],
  relatedContentItems: LayoutItem[]
): string[] {
  return uniqueDefinedStrings([
    ...sectionItems.map((item) => item.page),
    ...extractFeedLayoutPages(metadata.feedLayout, 'Visualforce'),
    ...relatedContentItems.map((item) => item.page),
  ]);
}

function extractCanvasApps(
  metadata: LayoutMetadata,
  sectionItems: LayoutItem[],
  relatedContentItems: LayoutItem[]
): string[] {
  return uniqueDefinedStrings([
    ...sectionItems.map((item) => item.canvas),
    ...extractFeedLayoutPages(metadata.feedLayout, 'Canvas'),
    ...relatedContentItems.map((item) => item.canvas),
  ]);
}

function extractCustomLinks(
  metadata: LayoutMetadata,
  sectionItems: LayoutItem[],
  relatedContentItems: LayoutItem[]
): string[] {
  const links = [...sectionItems.map((item) => item.customLink)];

  const summaryItems = normalizeArray(metadata.summaryLayout?.summaryLayoutItems);
  for (const item of summaryItems) {
    links.push(item.customLink);
  }

  const actionItems = normalizeArray(metadata.platformActionList?.platformActionListItems);
  for (const item of actionItems) {
    if (item.actionType === 'ActionLink') {
      links.push(item.actionName);
    }
  }

  links.push(...relatedContentItems.map((item) => item.customLink));

  return uniqueDefinedStrings(links);
}

function extractFeedLayoutPages(feedLayout: FeedLayout | undefined, componentType: 'Visualforce' | 'Canvas'): string[] {
  const components = [...normalizeArray(feedLayout?.leftComponents), ...normalizeArray(feedLayout?.rightComponents)];

  return uniqueDefinedStrings(
    components.filter((component) => component.componentType === componentType).map((component) => component.page)
  );
}
