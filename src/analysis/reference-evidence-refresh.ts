import { REFERENCE_EVIDENCE_TTL_MS } from '../dependencies/reference-resolution.js';
import type {
  ReferenceResolution,
  ReferenceResolutionProvider,
  ReferenceResolutionReport,
} from '../types/reference-resolution.js';

/** A slow analysis can outlive its earliest evidence; re-observe once without extending the TTL. */
export async function refreshExpiredReferenceEvidence(
  report: ReferenceResolutionReport,
  options: { provider: ReferenceResolutionProvider; targetOrg: string; apiVersion: string; now: number }
): Promise<ReferenceResolutionReport> {
  if (!report.target) return report;
  const expired = new Set(
    report.observations
      .filter(
        (observation) =>
          ['target-present', 'target-missing'].includes(observation.status) &&
          observation.evidence &&
          options.now - Date.parse(observation.evidence.observedAt) > REFERENCE_EVIDENCE_TTL_MS
      )
      .map((observation) => observation.reference)
  );
  if (expired.size === 0) return report;
  const refreshed = await options.provider.resolve([...expired], options.targetOrg, options.apiVersion);
  if (
    !refreshed.target ||
    refreshed.target.orgId !== report.target.orgId ||
    refreshed.target.principal !== report.target.principal ||
    refreshed.target.apiVersion !== report.target.apiVersion
  )
    return report;
  const replacements = new Map<string, ReferenceResolution[]>();
  for (const item of refreshed.observations) {
    if (!expired.has(item.reference)) continue;
    const key = scopeKey(item);
    const group = replacements.get(key) ?? [];
    group.push(item);
    replacements.set(key, group);
  }
  const observations = report.observations.flatMap((item) => {
    const key = scopeKey(item);
    const group = replacements.get(key);
    if (!group) return [item];
    replacements.set(key, []);
    return group;
  });
  return { ...report, observations };
}

function scopeKey(item: ReferenceResolution): string {
  return JSON.stringify([item.reference, item.consumer?.nodeId, item.consumer?.sourceDigest]);
}
