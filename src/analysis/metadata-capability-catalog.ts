import type { MetadataCapabilityCatalog, MetadataCapabilityEntry } from '../types/metadata-capability.js';
import { metadataCapabilityRegistry, type MetadataCapabilityRegistry } from './metadata-capability-registry.js';

export function buildMetadataCapabilityCatalog(
  registry: MetadataCapabilityRegistry = metadataCapabilityRegistry
): MetadataCapabilityCatalog {
  return { schemaVersion: '1.0', entries: registry.list() };
}

/** An evidence index, not a claim that a type deploys successfully in every org. */
export function renderMetadataCapabilitySupport(catalog: MetadataCapabilityCatalog): string {
  const introduction = [
    '# Metadata capability evidence',
    '',
    'Generated from the capability registry. Do not edit this table manually.',
    'Regenerate after compiling: `node scripts/generate-capability-support.mjs`.',
    '',
    `Catalog schema: ${catalog.schemaVersion}. Salesforce API versions are tracked per entry.`,
    'Statuses describe repository evidence for each dimension independently. Proven parsing or ordering does not prove deployment, activation, target availability, or runtime behavior.',
    '`absent` means no evidence is registered for that dimension; it does not mean the implementation is absent. The evidence catalog is incomplete and may lag existing scanners, parsers, or fixtures.',
    'Partial and absent capabilities require explicit validation. Unknown types remain unresolved; this table is not the complete Salesforce metadata catalog.',
    '',
    '<!-- prettier-ignore -->',
    '| Type | API | Channel | Discovery | Parsing | Dependencies | Ordering | Lifecycle | Fixtures |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ];
  return [...introduction, ...catalog.entries.map(renderEntry), ''].join('\n');
}

function renderEntry(entry: MetadataCapabilityEntry): string {
  const capabilities = entry.capabilities;
  return `| ${entry.vendorType} | ${entry.apiVersion} | ${entry.deploymentChannel} | ${capabilities.discovery.status} | ${capabilities.parsing.status} | ${capabilities.dependencies.status} | ${capabilities.ordering.status} | ${capabilities.lifecycle.status} | ${capabilities.fixtures.status} |`;
}
