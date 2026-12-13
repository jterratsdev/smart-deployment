import { supportsExperienceReference } from '../utils/experience-bundle-snapshot.js';
import type { DependencyAnalysisResult, DependencyGraph } from '../types/dependency.js';
import type {
  ExecutionProjection,
  ReferenceResolution,
  ReferenceResolutionReport,
  ReferenceTargetContext,
} from '../types/reference-resolution.js';
import { nativeDigitalContentIdentity } from '../utils/native-digital-content-identity.js';
import { getPlatformReferenceContract } from './platform-reference-contracts.js';
import { nativeReportName, supportsNativeReportReference } from './native-report-reference.js';
export { RECORD_ID_PLATFORM_CONTRACT } from './platform-reference-contracts.js';

export const REFERENCE_EVIDENCE_TTL_MS = 5 * 60 * 1000;

export type ExecutionProjectionOptions = {
  target?: ReferenceTargetContext;
  /** Explicit clock input keeps projection deterministic and replayable. */
  now?: string;
  maxAgeMs?: number;
  sourceDigests?: ReadonlyMap<string, string>;
};

export function resolvePlatformReferences(
  references: readonly string[],
  apiVersion: string,
  now: string
): ReferenceResolutionReport {
  if (!/^\d+\.0$/.test(apiVersion) || Number(apiVersion) < 61) return { observations: [] };
  return {
    observations: [...new Set(references)].flatMap((reference) => {
      const contract = getPlatformReferenceContract(reference);
      return contract
        ? [
            {
              reference,
              status: 'platform-contract' as const,
              reason: contract.reason,
              evidence: {
                resolver: contract.resolver,
                source: contract.source,
                apiVersion,
                observedAt: now,
                completeness: 'authoritative' as const,
              },
            },
          ]
        : [];
    }),
  };
}

export function getExecutionGraph(result: DependencyAnalysisResult): DependencyGraph {
  return result.executionGraph ?? result.graph;
}

function sameTarget(left: ReferenceTargetContext | undefined, right: ReferenceTargetContext | undefined): boolean {
  return Boolean(
    left &&
      right &&
      left.orgId === right.orgId &&
      left.principal === right.principal &&
      left.apiVersion === right.apiVersion
  );
}

function isPlatformContract(observation: ReferenceResolution): boolean {
  const evidence = observation.evidence;
  const contract = getPlatformReferenceContract(observation.reference);
  return (
    contract !== undefined &&
    evidence?.resolver === contract.resolver &&
    evidence.source === contract.source &&
    evidence.completeness === 'authoritative' &&
    /^\d+\.0$/.test(evidence.apiVersion) &&
    Number(evidence.apiVersion) >= 61
  );
}

function hasCurrentTargetEvidence(
  observation: ReferenceResolution,
  report: ReferenceResolutionReport,
  options: ExecutionProjectionOptions
): boolean {
  const evidence = observation.evidence;
  if (!evidence || !sameTarget(report.target, options.target) || !options.target || !options.now) return false;
  if (
    evidence.orgId !== options.target.orgId ||
    evidence.principal !== options.target.principal ||
    evidence.apiVersion !== options.target.apiVersion
  )
    return false;
  if (!evidence.resolver || !evidence.source) return false;
  const age = Date.parse(options.now) - Date.parse(evidence.observedAt);
  const maxAge = options.maxAgeMs ?? REFERENCE_EVIDENCE_TTL_MS;
  return Number.isFinite(age) && Number.isFinite(maxAge) && maxAge >= 0 && age >= 0 && age <= maxAge;
}

function validateObservation(
  observation: ReferenceResolution,
  report: ReferenceResolutionReport,
  options: ExecutionProjectionOptions
): ReferenceResolution {
  if (
    observation.consumer &&
    (observation.status !== 'target-present' ||
      !hasSupportedConsumer(observation) ||
      !/^[a-f0-9]{64}$/.test(observation.consumer.sourceDigest) ||
      options.sourceDigests?.get(observation.consumer.nodeId) !== observation.consumer.sourceDigest)
  )
    return { ...observation, status: 'target-unknown', reason: 'Consumer source evidence is missing or changed.' };
  if (observation.status === 'platform-contract') {
    return isPlatformContract(observation)
      ? observation
      : {
          ...observation,
          status: 'target-unknown',
          reason: 'Platform contract is not registered for this reference and API version.',
        };
  }
  if (['target-present', 'target-missing'].includes(observation.status)) {
    if (
      observation.boundReferences?.some((reference) =>
        observation.reference.startsWith('DashboardNavigation:')
          ? !/^Dashboard:[A-Za-z]\w*\/[A-Za-z]\w*$/.test(reference)
          : !/^(?:CustomObject:[A-Za-z][\w]*|CustomField:[A-Za-z][\w]*\.[A-Za-z][\w]*)$/.test(reference)
      )
    )
      return {
        ...observation,
        status: 'target-unknown',
        reason: 'Schema binding contains an invalid concrete identity.',
      };
    if (!hasCurrentTargetEvidence(observation, report, options))
      return {
        ...observation,
        status: 'target-unknown',
        reason: 'Target evidence is missing, stale or belongs to another execution context.',
      };
    if (observation.status === 'target-missing' && observation.evidence?.completeness !== 'authoritative')
      return {
        ...observation,
        status: 'target-unknown',
        reason: 'Non-observation is not authoritative evidence of absence.',
      };
  }
  return observation;
}

function hasSupportedConsumer(observation: ReferenceResolution): boolean {
  const node = observation.consumer?.nodeId ?? '';
  if (nativeReportName(node))
    return (
      observation.evidence?.resolver === 'native-page-validation' &&
      supportsNativeReportReference(observation.reference)
    );
  if (/^(?:FlexiPage|Layout):.+$/.test(node)) return true;
  if (node.startsWith('ExperienceBundle:'))
    return supportsExperienceReference(node.slice('ExperienceBundle:'.length), observation.reference);
  const contentName = node.startsWith('DigitalExperience:') ? node.slice('DigitalExperience:'.length) : '';
  if (nativeDigitalContentIdentity(contentName))
    return (
      observation.reference === `DigitalExperienceContentConfiguration:${encodeURIComponent(contentName)}` ||
      /^ExperienceComponent:[A-Za-z]\w*%3A[A-Za-z]\w*$/.test(observation.reference)
    );
  const workspace = /^DigitalExperienceBundle:(site\/[A-Za-z]\w*)$/.exec(node);
  return Boolean(
    workspace && observation.reference === `DigitalExperienceWorkspaceConfiguration:${encodeURIComponent(workspace[1])}`
  );
}

function satisfiesReference(observation: ReferenceResolution): boolean {
  if (observation.status === 'platform-contract') return true;
  if (observation.status !== 'target-present') return false;
  return !observation.reference.startsWith('MatchingRule:') || observation.readiness === 'active';
}

function satisfiedBindings(candidates: ReferenceResolution[], consumer: string): string[] | undefined {
  const scoped = candidates.filter((candidate) => candidate.consumer?.nodeId === consumer);
  const applicable = scoped.length ? scoped : candidates.filter((candidate) => !candidate.consumer);
  if (!applicable.length || !applicable.every(satisfiesReference)) return undefined;
  const bindings = applicable.map((candidate) => [...new Set(candidate.boundReferences ?? [])].sort());
  return new Set(bindings.map((binding) => binding.join('|'))).size === 1 ? bindings[0] : undefined;
}

/** Preserve the reference graph and remove only externally satisfied prerequisites.
 * A prior target version never substitutes for a definition included in this plan.
 */
export function buildExecutionProjection(
  graph: DependencyGraph,
  report: ReferenceResolutionReport,
  options: ExecutionProjectionOptions = {}
): ExecutionProjection {
  const observations = report.observations.map((observation) => validateObservation(observation, report, options));
  const byReference = new Map<string, ReferenceResolution[]>();
  for (const observation of observations) {
    byReference.set(observation.reference, [...(byReference.get(observation.reference) ?? []), observation]);
  }
  const projected = new Map(
    [...graph].map(([node, dependencies]) => [
      node,
      new Set(
        [...dependencies].flatMap((reference) => {
          const bindings = satisfiedBindings(byReference.get(reference) ?? [], node);
          return graph.has(reference) || bindings === undefined
            ? [reference]
            : bindings.filter((bound) => graph.has(bound));
        })
      ),
    ])
  );
  return { graph: projected, resolutions: { ...report, observations } };
}
