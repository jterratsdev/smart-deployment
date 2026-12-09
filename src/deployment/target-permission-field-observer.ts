import type { ReferenceEvidence, ReferenceResolution } from '../types/reference-resolution.js';

export type TargetPermissionField = {
  owner: string;
  field: string;
  hasDefinition: boolean;
  hasGrant: boolean;
};
export type TargetPermissionFieldLookup = (owner: string, field: string) => Promise<TargetPermissionField | undefined>;

export function createTargetPermissionFieldObserver(
  lookup?: TargetPermissionFieldLookup
): (reference: string, evidence: ReferenceEvidence) => Promise<ReferenceResolution> {
  return async (reference, evidence) => {
    const match = /^PermissionField:([A-Za-z]\w*)\.([A-Za-z]\w*)$/.exec(reference);
    const unknown = (): ReferenceResolution => ({
      reference,
      status: 'target-unknown',
      evidence,
      reason: 'Exact permission field definition and an existing grant were not observed.',
    });
    if (!match || !lookup) return unknown();
    const [, owner, field] = match;
    const observation = await lookup(owner, field).catch(() => undefined);
    if (
      observation?.owner !== owner ||
      observation.field !== field ||
      observation.hasDefinition !== true ||
      observation.hasGrant !== true
    )
      return unknown();
    return {
      reference,
      status: 'target-present',
      evidence,
      boundReferences: [`CustomField:${owner}.${field}`],
      reason: 'Exact field definition and existing grant establish a permission identity, not SOQL availability.',
    };
  };
}
