import type { DependencyEdge } from '../types/dependency.js';

const STRENGTH = { soft: 0, inferred: 1, hard: 2 } as const;

export function mergeExecutionConstraint(
  left: DependencyEdge['executionConstraint'],
  right: DependencyEdge['executionConstraint']
): DependencyEdge['executionConstraint'] {
  if (left === right) return left;
  // Unknown observations cannot erase an explicit restriction needed by unit policies.
  if (left === 'activation-after' || right === 'activation-after') return 'activation-after';
  if (left === 'must-exist-before' || right === 'must-exist-before') return 'must-exist-before';
  if (!left || !right || left === 'unknown' || right === 'unknown') return 'unknown';
  if ([left, right].every((constraint) => ['compile-order', 'same-transaction-allowed'].includes(constraint)))
    return 'compile-order';
  // Different activation/runtime/compile contracts cannot authorize contraction.
  return 'unknown';
}

/** Duplicate references add evidence; they cannot erase a restrictive observation
 * or turn AI/manual provenance into proof from a deterministic parser.
 */
export function mergeGraphEdge(previous: DependencyEdge | undefined, incoming: DependencyEdge): DependencyEdge {
  if (!previous) return { ...incoming };
  const executionConstraint = mergeExecutionConstraint(previous.executionConstraint, incoming.executionConstraint);
  const reasons = [
    ...new Set([previous.reason, incoming.reason].flatMap((reason) => reason?.split('\n') ?? [])),
  ].sort();
  return {
    from: incoming.from,
    to: incoming.to,
    type: STRENGTH[previous.type] >= STRENGTH[incoming.type] ? previous.type : incoming.type,
    source: previous.source === incoming.source ? previous.source : 'merged',
    ...(previous.relation && previous.relation === incoming.relation ? { relation: previous.relation } : {}),
    reason: reasons.length ? reasons.join('\n') : undefined,
    confidence:
      previous.confidence === undefined || incoming.confidence === undefined
        ? undefined
        : Math.min(previous.confidence, incoming.confidence),
    ...(executionConstraint ? { executionConstraint } : {}),
  };
}
