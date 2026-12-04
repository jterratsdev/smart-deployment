import type { ReferenceEvidence, ReferenceResolution } from '../types/reference-resolution.js';
import type { TargetDescribe } from './target-object-schema.js';

export function createTargetQuickActionParentObserver(
  describe: TargetDescribe
): (reference: string, evidence: ReferenceEvidence) => Promise<ReferenceResolution> {
  return async (reference, evidence) => {
    const unknown = (): ReferenceResolution => ({
      reference,
      evidence,
      status: 'target-unknown',
      reason: 'Quick action parent relationship was not observed uniquely in the target schema.',
    });
    const match = /^QuickActionParentField:([A-Za-z]\w*):([A-Za-z]\w*)$/.exec(reference);
    if (!match) return unknown();
    const [, owner, alias] = match;
    const schema = await describe(owner);
    if (schema?.name !== owner) return unknown();
    const fields = schema.fields.filter((field) => field.name === alias || field.relationshipName === alias);
    if (fields.length > 1) return { ...unknown(), status: 'ambiguous' };
    if (fields.length !== 1 || !fields[0].referenceTo?.length) return unknown();
    return {
      reference,
      evidence,
      status: 'target-present',
      boundReferences: [`CustomObject:${owner}`, `CustomField:${owner}.${fields[0].name}`],
      reason: 'Quick action parent relationship binds to an observed field; local definitions remain prerequisites.',
    };
  };
}
