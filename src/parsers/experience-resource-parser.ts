import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { extractSingleXmlRoot } from './parser-utils.js';

export type ExperienceJson = string | number | boolean | null | ExperienceJson[] | ExperienceJsonObject;
export type ExperienceJsonObject = { [key: string]: ExperienceJson };
export type ExperienceResourceFacts = {
  type: string;
  identities: Array<{ id: string; type: string }>;
  components: Array<{ name: string; attributes: ExperienceJsonObject }>;
  links: Array<{ field: string; target: string }>;
};

export function parseExperienceDescriptor(content: string): { label: string; type: string; urlPathPrefix: string } {
  if (XMLValidator.validate(content) !== true) throw new Error('Invalid ExperienceBundle XML');
  const definition = extractSingleXmlRoot<ExperienceJsonObject>(
    new XMLParser({ parseTagValue: false }).parse(content) as Record<string, unknown>,
    'ExperienceBundle'
  );
  return {
    label: string(definition.label, 'label'),
    type: string(definition.type, 'type'),
    urlPathPrefix: string(definition.urlPathPrefix, 'urlPathPrefix'),
  };
}

const RESOURCE_TYPES = new Set([
  'brandingSet',
  'site',
  'languageContainer',
  'appPage',
  'nativeConfig',
  'route',
  'theme',
  'view',
]);
const LINK_FIELDS = [
  'activeViewId',
  'appPageId',
  'currentThemeId',
  'activeBrandingSetId',
  'loginAppPageId',
  'mainAppPageId',
  'forgotPasswordRouteId',
  'selfRegistrationRouteId',
  'fallbackLanguageId',
];
const CHILD_TYPES = new Map([
  ['views', 'view'],
  ['regions', 'region'],
  ['components', 'component'],
  ['languages', 'language'],
]);

/** Parse structural references; component attributes remain explicit uninterpreted JSON. */
export function parseExperienceResource(content: string): ExperienceResourceFacts {
  const root = object(JSON.parse(content) as ExperienceJson);
  const type = string(root.type, 'type');
  if (!RESOURCE_TYPES.has(type)) throw new Error('Unsupported ExperienceBundle resource type');
  const facts: ExperienceResourceFacts = { type, identities: [], components: [], links: [] };
  collect(root, facts);
  return facts;
}

function collect(node: ExperienceJsonObject, facts: ExperienceResourceFacts): void {
  const type = string(node.type, 'type');
  if (node.id !== undefined) facts.identities.push({ id: string(node.id, 'id'), type });
  if (type === 'component' || type === 'view') {
    const name = string(node.componentName, 'componentName');
    if (!/^[A-Za-z][\w-]*:[A-Za-z][\w-]*$/.test(name)) throw new Error('Invalid ExperienceBundle component name');
    facts.components.push({
      name,
      attributes: node.componentAttributes === undefined ? {} : object(node.componentAttributes),
    });
  }
  for (const field of LINK_FIELDS) {
    if (node[field] !== undefined && node[field] !== null && node[field] !== '')
      facts.links.push({ field, target: string(node[field], field) });
  }
  if (type === 'theme' && node.layouts !== undefined) {
    for (const value of Object.values(object(node.layouts)))
      facts.links.push({ field: 'layouts', target: string(value, 'layout') });
  }
  collectChildren(node, facts);
}

function collectChildren(node: ExperienceJsonObject, facts: ExperienceResourceFacts): void {
  for (const [field, expectedType] of CHILD_TYPES) {
    const children = node[field];
    if (children === undefined) continue;
    if (!Array.isArray(children)) throw new Error(`ExperienceBundle ${field} must be an array`);
    for (const child of children) {
      const record = object(child);
      if (record.type !== expectedType) throw new Error(`Invalid ExperienceBundle ${field} entry type`);
      collect(record, facts);
    }
  }
}

function object(value: ExperienceJson): ExperienceJsonObject {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Expected ExperienceBundle JSON object');
  return value;
}

function string(value: ExperienceJson | undefined, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`ExperienceBundle requires ${field}`);
  return value;
}
