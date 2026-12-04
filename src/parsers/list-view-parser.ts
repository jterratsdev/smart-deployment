import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { listViewColumnReference } from '../dependencies/list-view-column-reference.js';
import {
  listViewFilterConfig,
  listViewFilterReference,
  type ListViewFilterMetadata,
} from '../dependencies/list-view-filter-reference.js';
import { normalizeArray } from './parser-utils.js';

type ListViewXml = ListViewFilterMetadata & {
  fullName?: string;
  label?: string;
  columns?: string | string[];
  queue?: string;
  sharedTo?: Record<string, string | string[]>;
};

const principalTypes = new Map([
  ['group', 'Group'],
  ['groups', 'Group'],
  ['queue', 'Queue'],
  ['role', 'Role'],
  ['roles', 'Role'],
  ['roleAndSubordinates', 'Role'],
  ['roleAndSubordinatesInternal', 'Role'],
  ['rolesAndSubordinates', 'Role'],
]);
const allUserScopes = new Set(['allInternalUsers', 'allCustomerPortalUsers', 'allPartnerUsers']);

/** List-view display aliases are not API field names; retain them for separate resolution. */
export function parseListView(name: string, xml: string): Set<string> {
  const identity = /^([A-Za-z]\w*)\.([A-Za-z]\w*)$/.exec(name);
  if (!identity) throw new Error('ListView requires an object-qualified name');
  if (XMLValidator.validate(xml) !== true) throw new Error('Invalid ListView XML');
  const document = new XMLParser({ parseTagValue: false }).parse(xml) as { ListView?: ListViewXml };
  const definition = document.ListView;
  if (!definition || typeof definition !== 'object') throw new Error('Missing ListView root');
  if (definition.fullName !== identity[2] || !definition.label?.trim() || !definition.filterScope?.trim()) {
    throw new Error('ListView requires matching fullName, label and filterScope');
  }
  const owner = identity[1];
  const dependencies = new Set([`CustomObject:${owner}`]);
  const columns = normalizeArray(definition.columns);
  columns.forEach((field, index) => {
    if (typeof field !== 'string' || !field.trim()) throw new Error('ListView requires nonempty field references');
    dependencies.add(
      /^[A-Za-z]\w*__c$/.test(field) ? `CustomField:${owner}.${field}` : listViewColumnReference(name, columns, index)
    );
  });
  const config = listViewFilterConfig(definition);
  if (!config) throw new Error('ListView requires valid filter scope and conditions');
  config.filters.forEach(({ field }, index) => {
    dependencies.add(
      /^[A-Za-z]\w*__c$/.test(field) ? `CustomField:${owner}.${field}` : listViewFilterReference(name, config, index)
    );
  });
  if (definition.queue) dependencies.add(`Queue:${definition.queue}`);
  addSharingReferences(dependencies, definition.sharedTo);
  return dependencies;
}

function addSharingReferences(dependencies: Set<string>, sharedTo: ListViewXml['sharedTo']): void {
  for (const [scope, values] of Object.entries(sharedTo ?? {})) {
    if (allUserScopes.has(scope)) continue;
    for (const value of normalizeArray(values)) {
      if (typeof value !== 'string' || !value.trim()) throw new Error('ListView requires nonempty sharing principals');
      const type = principalTypes.get(scope);
      dependencies.add(type ? `${type}:${value}` : `ListViewSharing:${scope}:${value}`);
    }
  }
}
