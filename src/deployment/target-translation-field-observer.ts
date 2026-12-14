import type { ReferenceEvidence, ReferenceResolution } from '../types/reference-resolution.js';
import type { TargetDescribe } from './target-object-schema.js';

export async function observeTranslationField(
  reference: string,
  describe: TargetDescribe,
  evidence: ReferenceEvidence
): Promise<ReferenceResolution> {
  const match = /^TranslationField:([A-Za-z]\w*):([A-Za-z]\w*)$/.exec(reference);
  if (!match) return { reference, status: 'target-unknown', reason: 'Invalid translation field identity.' };
  const [, owner, token] = match;
  const schema = await describe(owner);
  if (!schema || schema.name !== owner)
    return { reference, status: 'target-unknown', reason: 'Translation owner could not be verified.' };
  const candidates = schema.fields.filter(
    (field) =>
      field.custom === false &&
      /^[A-Za-z]\w*$/.test(field.name) &&
      (token === field.name || token === (field.name + '_' + owner).toLowerCase())
  );
  const proof = { ...evidence, source: `/services/data/v${evidence.apiVersion}/sobjects/${owner}/describe` };
  if (candidates.length !== 1)
    return {
      reference,
      status: candidates.length ? 'ambiguous' : 'target-unknown',
      reason: 'Translation token has no unique standard field on the target owner.',
      evidence: proof,
    };
  return {
    reference,
    status: 'target-present',
    reason: 'Target schema confirms a unique standard translation field.',
    evidence: proof,
    boundReferences: ['CustomObject:' + owner, 'CustomField:' + owner + '.' + candidates[0].name],
  };
}
