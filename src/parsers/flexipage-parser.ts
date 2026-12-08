/**
 * FlexiPage Parser
 * Parses Salesforce Lightning Page metadata files (.flexipage-meta.xml)
 *
 * @ac US-022-AC-1: Extract LWC component references
 * @ac US-022-AC-2: Extract Aura component references
 * @ac US-022-AC-3: Extract object references
 * @ac US-022-AC-4: Extract record type filters
 * @ac US-022-AC-5: Extract region configurations
 * @ac US-022-AC-6: Link to all component dependencies
 *
 * @issue #22
 */

import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { XMLParser } from 'fast-xml-parser';
import type { FlexiPageMetadata, QuickActionListItem, PlatformActionListItem } from '../types/salesforce/flexipage.js';
import {
  extractFlexiPageReferenceFacts,
  normalizeFlexiPageArray as normalizeArray,
  type FlexiPageFieldReference,
  type FlexiPageListViewReference,
} from './flexipage-reference-facts.js';

/**
 * Result of parsing a FlexiPage file
 */
export type FlexiPageParseResult = {
  sourceDigest: string;
  /** Name of the FlexiPage (from filename) */
  name: string;
  /** Master label */
  masterLabel: string;
  /** FlexiPage type (AppPage, HomePage, RecordPage, etc.) */
  type: string;
  /** SObject type (for RecordPage) */
  sobjectType?: string;
  /** Raw names; the project inventory determines Aura/LWC ownership. */
  componentReferences: string[];
  fieldReferences: FlexiPageFieldReference[];
  listViews: FlexiPageListViewReference[];
  /** @deprecated XML does not identify component implementation; use componentReferences. */
  lwcComponents: string[];
  /** @deprecated XML does not identify component implementation; use componentReferences. */
  auraComponents: string[];
  /** Objects referenced */
  objects: string[];
  /** Record type filters */
  recordTypeFilters: string[];
  /** Region names configured */
  regions: string[];
  /** Quick actions */
  quickActions: string[];
  /** All dependencies extracted from this FlexiPage */
  dependencies: {
    componentReferences: string[];
    fieldReferences: FlexiPageFieldReference[];
    listViews: FlexiPageListViewReference[];
    lwcComponents: string[];
    auraComponents: string[];
    objects: string[];
    recordTypes: string[];
    regions: string[];
    quickActions: string[];
  };
};

/**
 * Extract quick actions from FlexiPage
 */
function extractQuickActions(metadata: FlexiPageMetadata): string[] {
  const quickActions: string[] = [];

  if (metadata.quickActionList?.quickActionListItems) {
    const items = normalizeArray<QuickActionListItem>(metadata.quickActionList.quickActionListItems);
    for (const item of items) {
      quickActions.push(item.quickActionName);
    }
  }

  if (metadata.platformActionList?.platformActionListItems) {
    const items = normalizeArray<PlatformActionListItem>(metadata.platformActionList.platformActionListItems);
    for (const item of items) {
      if (item.actionType === 'QuickAction') {
        quickActions.push(item.actionName);
      }
    }
  }

  return [...new Set(quickActions)];
}

/**
 * Parse a FlexiPage metadata XML file
 *
 * @param filePath - Path to the .flexipage-meta.xml file
 * @param flexiPageName - Name of the FlexiPage (typically from filename)
 * @returns Parsed FlexiPage metadata with dependencies
 *
 * @example
 * const result = await parseFlexiPage(
 *   'force-app/main/default/flexipages/Account_Record_Page.flexipage-meta.xml',
 *   'Account_Record_Page'
 * );
 * console.log(result.sobjectType); // 'Account'
 * console.log(result.componentReferences); // ['c:accountSummary', 'c:AccountChart']
 */
export async function parseFlexiPage(filePath: string, flexiPageName: string): Promise<FlexiPageParseResult> {
  // Read and parse XML
  const xmlContent = await readFile(filePath, 'utf-8');
  const parser = new XMLParser({
    ignoreAttributes: false,
    parseAttributeValue: true,
    trimValues: true,
  });

  let parsed: unknown;
  try {
    parsed = parser.parse(xmlContent);
  } catch (error) {
    throw new Error(
      `Failed to parse FlexiPage XML at ${filePath}: ${error instanceof Error ? error.message : String(error)}`
    );
  }

  // Type assertion with validation
  const root = parsed as { FlexiPage?: FlexiPageMetadata };
  if (!root.FlexiPage) {
    throw new Error(`Invalid FlexiPage XML structure at ${filePath}: missing FlexiPage root element`);
  }

  const metadata = root.FlexiPage;

  // Extract regions
  const regions = normalizeArray(metadata.flexiPageRegions);
  const regionNames = regions.map((region) => region.name);

  // Extract components
  const {
    components: componentReferences,
    fields: fieldReferences,
    objects: regionObjects,
    recordTypes,
    listViews,
  } = extractFlexiPageReferenceFacts(regions, metadata.sobjectType);

  // Extract objects
  const objects: string[] = [];
  if (metadata.sobjectType) {
    objects.push(metadata.sobjectType);
  }
  objects.push(...regionObjects);

  // Extract quick actions
  const quickActions = extractQuickActions(metadata);
  const uniqueObjects = [...new Set(objects)];

  // Build result
  return {
    name: flexiPageName,
    sourceDigest: createHash('sha256').update(xmlContent).digest('hex'),
    masterLabel: metadata.masterLabel,
    type: metadata.type,
    sobjectType: metadata.sobjectType,
    componentReferences,
    fieldReferences,
    listViews,
    lwcComponents: [],
    auraComponents: [],
    objects: uniqueObjects,
    recordTypeFilters: recordTypes,
    regions: regionNames,
    quickActions,
    dependencies: {
      componentReferences,
      fieldReferences,
      listViews,
      lwcComponents: [],
      auraComponents: [],
      objects: uniqueObjects,
      recordTypes,
      regions: regionNames,
      quickActions,
    },
  };
}
