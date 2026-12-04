import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { extractSingleXmlRoot, normalizeArray } from './parser-utils.js';

export type PolicyMetadataType = 'Role' | 'ValidationRule' | 'TopicsForObjects' | 'Group' | 'PermissionSetGroup';
type PolicyMetadata = { fullName?: string; parentRole?: string; errorConditionFormula?: string };

/** Bounded explicit references; relationship formulas still require target schema. */
export function parsePolicyMetadata(type: PolicyMetadataType, name: string, xml: string): Set<string> {
  if (XMLValidator.validate(xml) !== true) throw new Error(`Invalid ${type} XML`);
  const parsed = new XMLParser({ parseTagValue: false }).parse(xml) as Partial<
    Record<PolicyMetadataType, PolicyMetadata>
  >;
  if (type === 'TopicsForObjects') return parseObjectTopics(name, parsed);
  if (type === 'Group' || type === 'PermissionSetGroup') return parseAccessGroup(type, name, parsed);
  const definition = parsed[type];
  if (!definition || typeof definition !== 'object') throw new Error(`Missing ${type} root`);
  const dependencies = new Set<string>();
  if (type === 'Role') {
    if (definition.parentRole?.trim()) dependencies.add(`Role:${definition.parentRole.trim()}`);
    return dependencies;
  }
  const [owner, member] = name.split('.');
  if (definition.fullName !== member) throw new Error('ValidationRule fullName does not match source name');
  dependencies.add(`CustomObject:${owner}`);
  const formula = (definition.errorConditionFormula ?? '').replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, ' ');
  for (const token of formula.match(/[A-Za-z_$][A-Za-z0-9_$]*(?:\.[A-Za-z_$][A-Za-z0-9_$]*)*/g) ?? []) {
    if (!token.includes('.') && token.endsWith('__c')) dependencies.add(`CustomField:${owner}.${token}`);
    if (token.startsWith('$Permission.')) dependencies.add(`CustomPermission:${token.slice('$Permission.'.length)}`);
  }
  return dependencies;
}

type AccessGroupDefinition = {
  fullName?: string;
  name?: string;
  label?: string;
  doesIncludeBosses?: string;
  hasActivationRequired?: string;
  status?: string;
  permissionSets?: string | string[];
  mutingPermissionSets?: string | string[];
};

function parseAccessGroup(
  type: 'Group' | 'PermissionSetGroup',
  name: string,
  parsed: Partial<Record<PolicyMetadataType, PolicyMetadata>>
): Set<string> {
  const definition = extractSingleXmlRoot<AccessGroupDefinition>(parsed, type);
  if (definition.fullName !== undefined && definition.fullName !== name)
    throw new Error(`${type} fullName does not match source name`);
  const label = type === 'Group' ? definition.name : definition.label;
  if (typeof label !== 'string' || !label.trim()) throw new Error(`${type} requires a label`);
  if (type === 'Group') {
    if (!['true', 'false', '1', '0'].includes(definition.doesIncludeBosses ?? ''))
      throw new Error('Group requires boolean doesIncludeBosses');
    return new Set();
  }
  if (
    definition.hasActivationRequired !== undefined &&
    !['true', 'false', '1', '0'].includes(definition.hasActivationRequired)
  )
    throw new Error('PermissionSetGroup hasActivationRequired must be boolean');
  if (definition.status !== undefined && !['Updated', 'Outdated', 'Updating', 'Failed'].includes(definition.status))
    throw new Error('Invalid PermissionSetGroup status');
  const dependencies = new Set<string>();
  for (const [field, dependencyType] of [
    ['permissionSets', 'PermissionSet'],
    ['mutingPermissionSets', 'MutingPermissionSet'],
  ] as const) {
    for (const member of normalizeArray(definition[field])) {
      if (typeof member !== 'string' || !/^[A-Za-z][\w]*$/.test(member))
        throw new Error(`Invalid ${type} ${field} reference`);
      dependencies.add(`${dependencyType}:${member}`);
    }
  }
  return dependencies;
}

function parseObjectTopics(name: string, parsed: Partial<Record<PolicyMetadataType, PolicyMetadata>>): Set<string> {
  const definition = extractSingleXmlRoot<{ entityApiName?: string; enableTopics?: string }>(
    parsed,
    'TopicsForObjects'
  );
  if (!/^[A-Za-z][\w]*$/.test(name) || definition.entityApiName !== name)
    throw new Error('TopicsForObjects entityApiName does not match source name');
  if (!['true', 'false', '1', '0'].includes(definition.enableTopics ?? ''))
    throw new Error('TopicsForObjects requires a boolean enableTopics value');
  return new Set([`CustomObject:${name}`]);
}
