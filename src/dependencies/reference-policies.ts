import { nativeDigitalContentIdentity } from '../utils/native-digital-content-identity.js';
import type { ReferenceResolution } from '../types/reference-resolution.js';
import { nativeReportName, supportsNativeReportReference } from './native-report-reference.js';

export function supportsExperienceReference(name: string, reference: string): boolean {
  return (
    /^[A-Za-z]\w*$/.test(name) &&
    (reference === 'ExperienceConfiguration:' + name ||
      /^ExperienceComponent:(?:community_builder|community_byo|community_layout|community_login|experience_availability|forceChatter|forceCommunity|industries_service_excellence|salesforceIdentity|selfService|siteforce)%3A[A-Za-z]\w*$/.test(
        reference
      ))
  );
}

export function layoutOwner(name: string): string | undefined {
  return /^([A-Za-z]\w*)-.+$/.exec(name)?.[1];
}

export function supportsLayoutReference(name: string, reference: string): boolean {
  const owner = layoutOwner(name);
  const match = /^(?:CustomField|QuickAction):([A-Za-z]\w*)\.([A-Za-z]\w*)$/.exec(reference);
  return !!match && match[1] === owner && !match[2].includes('__');
}

type ConsumerPolicy = (name: string, observation: ReferenceResolution) => boolean;
const page: ConsumerPolicy = (name) => /^.+$/.test(name);
const consumers = new Map<string, ConsumerPolicy>([
  ['FlexiPage', page],
  [
    'Layout',
    (name, observation): boolean =>
      observation.evidence?.resolver === 'native-page-validation' &&
      supportsLayoutReference(name, observation.reference),
  ],
  [
    'Report',
    (name, observation): boolean =>
      Boolean(nativeReportName('Report:' + name)) &&
      observation.evidence?.resolver === 'native-page-validation' &&
      supportsNativeReportReference(observation.reference),
  ],
  ['ExperienceBundle', (name, observation): boolean => supportsExperienceReference(name, observation.reference)],
  [
    'DigitalExperience',
    (name, { reference }): boolean =>
      Boolean(nativeDigitalContentIdentity(name)) &&
      (reference === 'DigitalExperienceContentConfiguration:' + encodeURIComponent(name) ||
        /^ExperienceComponent:[A-Za-z]\w*%3A[A-Za-z]\w*$/.test(reference)),
  ],
  [
    'DigitalExperienceBundle',
    (name, { reference }): boolean =>
      /^site\/[A-Za-z]\w*$/.test(name) &&
      reference === 'DigitalExperienceWorkspaceConfiguration:' + encodeURIComponent(name),
  ],
]);

type ReferencePolicy = {
  binding?: RegExp;
  ready?: (observation: ReferenceResolution) => boolean;
};
const schemaBinding = /^(?:CustomObject:[A-Za-z]\w*|CustomField:[A-Za-z]\w*\.[A-Za-z]\w*)$/;
const references = new Map<string, ReferencePolicy>([
  ['DashboardNavigation', { binding: /^Dashboard:[A-Za-z]\w*\/[A-Za-z]\w*$/ }],
  ['MatchingRule', { ready: (observation): boolean => observation.readiness === 'active' }],
]);

export function acceptsConsumer(observation: ReferenceResolution): boolean {
  const node = observation.consumer?.nodeId ?? '';
  const separator = node.indexOf(':');
  return separator > 0 && (consumers.get(node.slice(0, separator))?.(node.slice(separator + 1), observation) ?? false);
}

export function acceptsBindings(observation: ReferenceResolution): boolean {
  const pattern = references.get(observation.reference.split(':', 1)[0])?.binding ?? schemaBinding;
  return observation.boundReferences?.every((binding) => pattern.test(binding)) ?? true;
}

export function isReady(observation: ReferenceResolution): boolean {
  return references.get(observation.reference.split(':', 1)[0])?.ready?.(observation) ?? true;
}
