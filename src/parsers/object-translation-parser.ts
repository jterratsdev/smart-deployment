import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { normalizeArray } from './parser-utils.js';

type NamedTranslation = { name?: string; layout?: string };
const REFERENCE_TYPES = {
  fields: 'CustomField',
  fieldSets: 'FieldSet',
  quickActions: 'QuickAction',
  recordTypes: 'RecordType',
  sharingReasons: 'SharingReason',
  validationRules: 'ValidationRule',
  webLinks: 'WebLink',
  workflowTasks: 'WorkflowTask',
} as const;
type TranslationMetadata = Partial<
  Record<keyof typeof REFERENCE_TYPES | 'layouts' | 'standardFields', NamedTranslation | NamedTranslation[]>
>;

export function parseObjectTranslation(name: string, xml: string): Set<string> {
  const owner = translationOwner(name);
  const definition = parseTranslationXml<TranslationMetadata>(xml, 'CustomObjectTranslation');
  const dependencies = new Set<string>([`CustomObject:${owner}`]);
  for (const [section, type] of Object.entries(REFERENCE_TYPES)) {
    for (const reference of normalizeArray(definition[section as keyof typeof REFERENCE_TYPES])) {
      if (!reference.name?.trim()) continue;
      dependencies.add(
        type === 'CustomField' ? translationFieldReference(owner, reference.name) : `${type}:${owner}.${reference.name}`
      );
    }
  }
  for (const reference of normalizeArray(definition.layouts)) {
    if (reference.layout?.trim()) dependencies.add(`Layout:${owner}-${reference.layout}`);
  }
  for (const reference of normalizeArray(definition.standardFields)) {
    if (reference.name?.trim()) dependencies.add(standardTranslationReference(owner, reference.name));
  }
  return dependencies;
}

export function parseFieldTranslation(translationName: string, xml: string): string {
  const definition = parseTranslationXml<NamedTranslation>(xml, 'CustomFieldTranslation');
  if (!definition.name?.trim()) throw new Error('Field translation requires a name');
  return translationFieldReference(translationOwner(translationName), definition.name);
}

function translationOwner(name: string): string {
  const match = /^([A-Za-z][A-Za-z0-9_]*)-[A-Za-z][A-Za-z0-9_-]*$/.exec(name);
  if (!match) throw new Error('Object translation requires an object-language identity');
  return match[1];
}

function translationFieldReference(owner: string, field: string): string {
  return field.endsWith('__c') ? `CustomField:${owner}.${field}` : standardTranslationReference(owner, field);
}

function standardTranslationReference(owner: string, field: string): string {
  if (owner === 'Account' && field === 'rating_account') return 'CustomField:Account.Rating';
  return `TranslationField:${owner}:${field}`;
}

function parseTranslationXml<T>(xml: string, root: string): T {
  if (XMLValidator.validate(xml) !== true) throw new Error(`Invalid ${root} XML`);
  const parsed = new XMLParser({ parseTagValue: false }).parse(xml) as Record<string, T>;
  const definition = parsed[root];
  if (definition === undefined) throw new Error(`Missing ${root} root`);
  return (definition === '' ? {} : definition) as T;
}
