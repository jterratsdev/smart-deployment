import type { ReferenceEvidence, ReferenceResolution } from '../types/reference-resolution.js';

export type TargetMetadataType =
  | 'ApexClass'
  | 'Flow'
  | 'GenAiPromptTemplate'
  | 'AiAuthoringBundle'
  | 'NamedCredential'
  | 'ExternalServiceRegistration';
export type TargetMetadataIdentity = { fullName: string; type?: string };
export type TargetMetadataLister = (type: TargetMetadataType) => Promise<readonly TargetMetadataIdentity[]>;
const TARGET_METADATA_TYPES: readonly string[] = [
  'ApexClass',
  'Flow',
  'GenAiPromptTemplate',
  'AiAuthoringBundle',
  'NamedCredential',
  'ExternalServiceRegistration',
];

export function isTargetMetadataType(kind: string): kind is TargetMetadataType {
  return TARGET_METADATA_TYPES.includes(kind);
}

/** List results can establish presence; omissions never establish global absence. */
export function createTargetMetadataObserver(
  list: TargetMetadataLister | undefined
): (
  reference: string,
  type: TargetMetadataType,
  name: string,
  evidence: ReferenceEvidence
) => Promise<ReferenceResolution> {
  const inventories = new Map<TargetMetadataType, Promise<readonly TargetMetadataIdentity[] | undefined>>();
  return async (reference, type, name, evidence) => {
    const unknown = (reason: string): ReferenceResolution => ({
      reference,
      status: 'target-unknown',
      reason,
      evidence,
    });
    if (!/^[A-Za-z_][\w]*(?:\.[A-Za-z_][\w]*)?$/.test(name)) return unknown('Metadata reference identity is invalid.');
    if (!list) return unknown('Target metadata inventory is unavailable.');
    if (!inventories.has(type))
      inventories.set(
        type,
        list(type).catch(() => undefined)
      );
    const records = await inventories.get(type);
    if (!records) return unknown('Target metadata lookup failed or is unavailable to this principal.');
    const matches = records.filter((record) => record.fullName === name && (!record.type || record.type === type));
    if (matches.length > 1)
      return { reference, status: 'ambiguous', reason: 'Multiple metadata identities were returned.', evidence };
    if (matches.length === 1)
      return {
        reference,
        status: 'target-present',
        reason: 'Exact metadata identity observed in the target inventory.',
        evidence,
      };
    return unknown('Metadata was not observed; list limits and principal visibility do not prove absence.');
  };
}
