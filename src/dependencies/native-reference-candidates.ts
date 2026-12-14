import type { MetadataComponent } from '../types/metadata.js';
import { supportsExperienceReference, supportsLayoutReference } from './reference-policies.js';
import { nativeReportName, supportsNativeReportReference } from './native-report-reference.js';

type NativeReferencePolicy = {
  select: (component: MetadataComponent) => string[];
  requiresUnknown?: boolean;
};

function layout(component: MetadataComponent): string[] {
  if (component.facts?.kind !== 'layout') return [];
  return (component.facts.ownerReferences ?? []).filter(
    (reference) => component.dependencies.has(reference) && supportsLayoutReference(component.name, reference)
  );
}

function report(component: MetadataComponent): string[] {
  if (component.facts?.kind !== 'report' || !nativeReportName('Report:' + component.name)) return [];
  return [...component.dependencies].filter(supportsNativeReportReference);
}

function experience(component: MetadataComponent): string[] {
  const dependencies = [...component.dependencies];
  if (!dependencies.some((dep) => dep.startsWith('Network:'))) return [];
  return dependencies.filter((ref) => supportsExperienceReference(component.name, ref));
}

function digitalContent(component: MetadataComponent): string[] {
  if (component.facts?.kind !== 'digital-content' || !component.facts.isNativeValidationSupported) return [];
  const guard = 'DigitalExperienceContentConfiguration:' + encodeURIComponent(component.name);
  return [...component.dependencies].filter(
    (reference) => reference === guard || reference.startsWith('ExperienceComponent:')
  );
}

function workspace(component: MetadataComponent): string[] {
  if (
    component.facts?.kind !== 'digital-workspace' ||
    !component.facts.isNativeValidationSupported ||
    !/^site\/[A-Za-z]\w*$/.test(component.name)
  )
    return [];
  const reference = 'DigitalExperienceWorkspaceConfiguration:' + encodeURIComponent(component.name);
  return component.dependencies.has(reference) ? [reference] : [];
}

function flexiPage(component: MetadataComponent): string[] {
  return (component.dependencyDetails ?? [])
    .filter(
      (detail) =>
        detail.source === 'parser' &&
        detail.relation === 'page-component' &&
        detail.kind === 'hard' &&
        /^[a-z][\w]*:[A-Za-z][\w]*$/.test(detail.nodeId)
    )
    .map((detail) => detail.nodeId);
}

const policies = new Map<MetadataComponent['type'], NativeReferencePolicy>([
  ['Report', { select: report, requiresUnknown: true }],
  ['Layout', { select: layout, requiresUnknown: true }],
  ['ExperienceBundle', { select: experience }],
  ['DigitalExperience', { select: digitalContent }],
  ['DigitalExperienceBundle', { select: workspace }],
  ['FlexiPage', { select: flexiPage }],
]);

export function nativeCandidateReferences(component: MetadataComponent): string[] {
  return policies.get(component.type)?.select(component) ?? [];
}

export function requiresUnknownObservation(type: MetadataComponent['type']): boolean {
  return policies.get(type)?.requiresUnknown ?? false;
}
