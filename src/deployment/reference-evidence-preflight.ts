import type { DependencyAnalysisResult } from '../types/dependency.js';
import type { ReferenceResolutionProvider, ReferenceTargetContext } from '../types/reference-resolution.js';
import { resolveAnalysisReferences } from '../analysis/reference-resolution-service.js';

/** Do not authorize execution from persisted target observations alone. */
export async function refreshReferenceEvidence(
  result: DependencyAnalysisResult,
  targetOrg: string | undefined,
  apiVersion: string,
  provider?: ReferenceResolutionProvider
): Promise<DependencyAnalysisResult> {
  const previous = result.referenceResolutions?.target;
  if (!previous) return result;
  if (!targetOrg) throw new Error('Target-bound dependency evidence requires a target org.');
  const refreshed = await resolveAnalysisReferences(result, { targetOrg, apiVersion, provider });
  assertReferenceTargetMatches(previous, refreshed.referenceResolutions?.target);
  return refreshed;
}

export function assertReferenceTargetMatches(
  previous: ReferenceTargetContext | undefined,
  current: ReferenceTargetContext | undefined
): void {
  if (
    previous &&
    (!current ||
      current.orgId !== previous.orgId ||
      current.principal !== previous.principal ||
      current.apiVersion !== previous.apiVersion)
  ) {
    throw new Error(
      'Dependency evidence target context changed or could not be verified. Rebuild the deployment plan.'
    );
  }
}
