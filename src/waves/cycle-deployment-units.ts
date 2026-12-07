import type { DependencyEdge, DependencyGraph, NodeId } from '../types/dependency.js';
import { CycleRemediationPlanner } from '../dependencies/cycle-remediation-planner.js';

/** Only explicit transaction-compatible references authorize an indivisible cycle.
 * Dependency weight or metadata type cannot override strict ordering constraints.
 */
export function findCompatibleCycleUnits(graph: DependencyGraph, edges: readonly DependencyEdge[]): Array<Set<NodeId>> {
  const constraints = new Map<string, DependencyEdge[]>();
  for (const edge of edges) {
    const key = `${edge.from}->${edge.to}`;
    constraints.set(key, [...(constraints.get(key) ?? []), edge]);
  }
  return new CycleRemediationPlanner(graph).createPlan().cycles.flatMap(({ nodes }) => {
    if (nodes.length < 2 || nodes.some((node) => !graph.has(node))) return [];
    const members = new Set(nodes);
    const compatible = nodes.every((from) =>
      [...graph.get(from)!]
        .filter((to) => members.has(to))
        .every((to) => {
          const references = constraints.get(`${from}->${to}`);
          return (
            references?.length &&
            references.every(
              (edge) => edge.source === 'parser' && edge.executionConstraint === 'same-transaction-allowed'
            )
          );
        })
    );
    return compatible ? [members] : [];
  });
}
