import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { assertNoIdentitySeparators, extractSingleXmlRoot, normalizeArray } from './parser-utils.js';

type AssetLink = { access?: string; name?: string; isManagingWorkspace?: string };
type AssetDefinition = {
  masterLabel?: string;
  language?: string;
  format?: string;
  isVisibleByExternalUsers?: string;
  originNetwork?: string;
  versions?: { version?: Array<{ number?: string; pathOnClient?: string; zipEntry?: string }> };
  relationships?: Record<string, AssetLink | AssetLink[]>;
};

export function parseContentAsset(xml: string): Set<string> {
  if (XMLValidator.validate(xml) !== true) throw new Error('Invalid ContentAsset XML');
  const parsed = new XMLParser({ parseTagValue: false }).parse(xml) as Record<string, unknown>;
  const asset = extractSingleXmlRoot<AssetDefinition>(parsed, 'ContentAsset');
  if (![asset.masterLabel, asset.language].every(nonempty)) throw new Error('ContentAsset requires label and language');
  if (asset.isVisibleByExternalUsers !== undefined) validateBoolean(asset.isVisibleByExternalUsers);
  validateOriginalVersion(asset);
  const dependencies = new Set<string>();
  if (asset.originNetwork !== undefined) dependencies.add(assetLinkReference('network', asset.originNetwork));
  for (const [kind, links] of Object.entries(asset.relationships ?? {})) {
    if (!['organization', 'network', 'workspace', 'emailTemplate', 'insightApplication'].includes(kind))
      throw new Error('Unsupported ContentAsset relationship');
    if (kind === 'organization' && Array.isArray(links)) throw new Error('Duplicate ContentAsset organization link');
    for (const link of normalizeArray(links)) {
      if (!['VIEWER', 'COLLABORATOR', 'INFERRED'].includes(link.access ?? ''))
        throw new Error('Invalid ContentAsset relationship access');
      if (link.isManagingWorkspace !== undefined) validateBoolean(link.isManagingWorkspace);
      if (kind !== 'organization') dependencies.add(assetLinkReference(kind, link.name));
    }
  }
  return dependencies;
}

function validateOriginalVersion(asset: AssetDefinition): void {
  const versions = normalizeArray(asset.versions?.version);
  if ((asset.format !== undefined && asset.format !== 'Original') || versions.length !== 1)
    throw new Error('ContentAsset requires one Original version; version archives are not supported');
  if (!nonempty(versions[0].number) || !nonempty(versions[0].pathOnClient) || versions[0].zipEntry)
    throw new Error('Invalid Original ContentAsset version');
}

function nonempty(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function validateBoolean(value: string): void {
  if (!['true', 'false', '1', '0'].includes(value)) throw new Error('Invalid ContentAsset boolean flag');
}

function assetLinkReference(kind: string, name: string | undefined): string {
  if (!nonempty(name)) throw new Error('ContentAsset relationship requires an exact target name');
  if (kind === 'network') {
    assertNoIdentitySeparators(name, 'ContentAsset network');
    return `Network:${name}`;
  }
  return `ContentAssetLink:${kind}:${encodeURIComponent(name)}`;
}
