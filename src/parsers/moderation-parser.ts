import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { extractSingleXmlRoot } from './parser-utils.js';

export type ModerationMetadataType = 'KeywordList' | 'UserCriteria' | 'ModerationRule';

export function parseModerationMetadata(type: ModerationMetadataType, name: string, xml: string): Set<string> {
  if (XMLValidator.validate(xml) !== true) throw new Error(`Invalid ${type} XML`);
  const parsed = new XMLParser({ parseTagValue: false }).parse(xml) as Record<string, unknown>;
  const definition = extractSingleXmlRoot<Record<string, unknown>>(parsed, type);
  const separator = name.lastIndexOf('.');
  if (separator < 1 || separator === name.length - 1) throw new Error(`${type} requires a site-qualified name`);
  requireText(definition.masterLabel, 'masterLabel');
  const dependencies = new Set([`Network:${name.slice(0, separator)}`]);
  if (type === 'UserCriteria') {
    for (const profile of values(definition.profiles)) dependencies.add(`Profile:${requireText(profile, 'profiles')}`);
  }
  if (type === 'ModerationRule') addRuleDependencies(definition, dependencies);
  return dependencies;
}

function addRuleDependencies(definition: Record<string, unknown>, dependencies: Set<string>): void {
  requireText(definition.action, 'action');
  if (!['true', 'false', '1', '0'].includes(requireText(definition.active, 'active')))
    throw new Error('ModerationRule requires boolean active');
  for (const criteria of values(definition.userCriteria))
    dependencies.add(`UserCriteria:${requireText(criteria, 'userCriteria')}`);
  for (const entity of values(definition.entitiesAndFields)) {
    if (typeof entity !== 'object' || entity === null || Array.isArray(entity))
      throw new Error('ModerationRule requires structured entitiesAndFields');
    const fields = entity as Record<string, unknown>;
    requireText(fields.entityName, 'entityName');
    if (fields.keywordList !== undefined)
      dependencies.add(`KeywordList:${requireText(fields.keywordList, 'keywordList')}`);
    // Moderation selectors include RawBody/RawCommentBody, which are not ordinary API fields.
    if (fields.fieldName !== undefined) requireText(fields.fieldName, 'fieldName');
  }
}

function requireText(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`Moderation metadata requires a single ${field}`);
  return value.trim();
}

function values(value: unknown): unknown[] {
  return value === undefined ? [] : Array.isArray(value) ? value : [value];
}
