import type { ReferenceEvidence, ReferenceResolution } from '../types/reference-resolution.js';

export type TargetStandardPermissionSet = {
  Name: string;
  NamespacePrefix: string | null;
  IsOwnedByProfile: boolean;
  Type: string;
};
export type TargetStandardPermissionSetLookup = (
  name: string,
  namespace: string | null
) => Promise<TargetStandardPermissionSet[]>;

/** Standard permission sets can be omitted from Metadata API listMetadata. */
export function createTargetStandardPermissionSetObserver(
  lookup?: TargetStandardPermissionSetLookup
): (reference: string, evidence: ReferenceEvidence) => Promise<ReferenceResolution> {
  const cache = new Map<string, Promise<TargetStandardPermissionSet[] | undefined>>();
  return async (reference, evidence) => {
    const unknown: ReferenceResolution = {
      reference,
      evidence,
      status: 'target-unknown',
      reason: 'Exact standalone standard permission set identity was not verified.',
    };
    const fullName = /^PermissionSet:([A-Za-z][\w]*)$/.exec(reference)?.[1];
    if (!fullName || !lookup) return unknown;
    const separator = fullName.indexOf('__');
    const namespace = separator < 0 ? null : fullName.slice(0, separator);
    const name = separator < 0 ? fullName : fullName.slice(separator + 2);
    if (!/^[A-Za-z][\w]*$/.test(name)) return unknown;
    let request = cache.get(fullName);
    if (!request) {
      request = lookup(name, namespace).catch(() => undefined);
      cache.set(fullName, request);
    }
    const records = await request;
    if (!Array.isArray(records)) return unknown;
    if (records.length > 1) return { ...unknown, status: 'ambiguous' };
    const record = records[0];
    if (
      !record ||
      record.Name !== name ||
      record.NamespacePrefix !== namespace ||
      record.IsOwnedByProfile !== false ||
      record.Type !== 'Standard'
    )
      return unknown;
    return {
      reference,
      evidence,
      status: 'target-present',
      reason:
        'Exact standard permission set name and namespace observed independently of profiles; no assignments were changed.',
    };
  };
}
