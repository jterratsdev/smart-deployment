import type { ReferenceEvidence, ReferenceResolution } from '../types/reference-resolution.js';

export type TargetExternalServiceAction = {
  name?: string;
  type?: string;
  invalidAction?: boolean;
  actionErrorDetail?: string | { message?: string } | null;
};
export type TargetExternalServiceActionLookup = (name: string) => Promise<TargetExternalServiceAction | undefined>;

export function createTargetExternalServiceActionObserver(
  lookup?: TargetExternalServiceActionLookup
): (reference: string, evidence: ReferenceEvidence) => Promise<ReferenceResolution> {
  return async (reference, evidence) => {
    const name = reference.slice('ExternalServiceAction:'.length);
    const unknown = (reason: string): ReferenceResolution => ({
      reference,
      status: 'target-unknown',
      reason,
      evidence,
    });
    if (!reference.startsWith('ExternalServiceAction:') || !/^[A-Za-z]\w*\.[A-Za-z]\w*$/.test(name)) {
      return unknown('External service action identity is invalid or unqualified.');
    }
    if (!lookup) return unknown('External service action lookup is unavailable.');
    const action = await lookup(name).catch(() => undefined);
    if (
      action?.name !== name ||
      action.type !== 'EXTERNAL_SERVICE' ||
      action.invalidAction !== false ||
      action.actionErrorDetail !== null
    ) {
      return unknown('Exact valid external service action was not observed for the authenticated principal.');
    }
    return {
      reference,
      status: 'target-present',
      evidence,
      reason:
        'Exact external service action is available; Flow input/output compatibility requires separate validation.',
    };
  };
}
