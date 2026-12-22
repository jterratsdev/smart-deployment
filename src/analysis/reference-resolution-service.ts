import type { DependencyAnalysisResult } from '../types/dependency.js';
import type { ReferenceResolutionProvider } from '../types/reference-resolution.js';
import { buildExecutionProjection, resolvePlatformReferences } from '../dependencies/reference-resolution.js';
import { SfTargetReferenceProvider } from '../deployment/sf-target-reference-provider.js';
import { refreshExpiredReferenceEvidence } from './reference-evidence-refresh.js';

/** Resolve external facts without changing the source reference graph. */
export async function resolveAnalysisReferences(
  result: DependencyAnalysisResult,
  options: { targetOrg?: string; apiVersion: string; provider?: ReferenceResolutionProvider }
): Promise<DependencyAnalysisResult> {
  const references = new Set<string>();
  for (const dependencies of result.graph.values()) {
    for (const reference of dependencies) if (!result.graph.has(reference)) references.add(reference);
  }
  for (const component of result.components.values()) {
    if (component.facts?.kind !== 'duplicate-rule') continue;
    for (const reference of component.facts.references) {
      if (reference.outcome !== 'target-unknown') continue;
      references.add(
        reference.kind === 'matching-rule'
          ? reference.identity.replace(/^MatchingRules:/, 'MatchingRule:').replace('#', '.')
          : reference.identity
      );
    }
  }
  const now = new Date().toISOString();
  const excluded = new Set(result.scopeExcludedLocalReferences ?? []);
  for (const reference of excluded) references.delete(reference);
  const provider = options.provider ?? new SfTargetReferenceProvider();
  let report =
    options.targetOrg && (references.size > 0 || result.referenceResolutions?.target)
      ? await provider.resolve([...references], options.targetOrg, options.apiVersion)
      : resolvePlatformReferences([...references], options.apiVersion, now);
  if (options.targetOrg)
    report = await refreshExpiredReferenceEvidence(report, {
      provider,
      targetOrg: options.targetOrg,
      apiVersion: options.apiVersion,
      now: Date.now(),
    });
  report.observations = [
    ...report.observations
      .filter((observation) => !excluded.has(observation.reference))
      .map((observation) =>
        observation.boundReferences?.some((reference) => excluded.has(reference))
          ? {
              ...observation,
              status: 'target-unknown' as const,
              reason:
                'Local bound prerequisite excluded by deployment scope; include its source definition in the scope.',
            }
          : observation
      ),
    ...[...excluded].map((reference) => ({
      reference,
      status: 'target-unknown' as const,
      reason: 'Local prerequisite excluded by deployment scope; include its source definition in the scope.',
    })),
  ];
  const projection = buildExecutionProjection(result.graph, report, {
    target: report.target,
    sourceDigests: new Map(
      [...result.components].flatMap(([id, component]) =>
        component.sourceDigest ? [[id, component.sourceDigest] as const] : []
      )
    ),
    now: new Date().toISOString(),
  });
  return { ...result, executionGraph: projection.graph, referenceResolutions: projection.resolutions };
}
