import type { DependencyEdge, DependencyGraph, NodeId } from '../types/dependency.js';
import { findApexCompilationUnits } from './apex-compilation-units.js';
import { createViewOverridePolicy, type ViewOverridePolicy } from './view-override-policy.js';

// Bound this policy to the schema/code/UI chain exercised by the real-deploy
// experiment. Other metadata keeps its own prerequisite and activation rules.
const CO_DEPLOYMENT_TYPES = new Set([
  'CustomObject',
  'CustomField',
  'FlexiPage',
  'LightningComponentBundle',
  'ApexClass',
]);

export type DeploymentUnits = {
  graph: DependencyGraph;
  members: Map<NodeId, NodeId[]>;
  unitByComponent: Map<NodeId, NodeId>;
};

function isPageOverride(from: NodeId, to: NodeId): boolean {
  return from.startsWith('CustomObject:') && to.startsWith('FlexiPage:');
}

function reachesObject(page: NodeId, object: NodeId, graph: DependencyGraph): boolean {
  const visited = new Set<NodeId>();
  const pending = [page];
  while (pending.length) {
    const node = pending.pop()!;
    if (node === object) return true;
    if (visited.has(node)) continue;
    visited.add(node);
    pending.push(...(graph.get(node) ?? []));
  }
  return false;
}

function dependencyClosure(root: NodeId, graph: DependencyGraph, policy: ViewOverridePolicy): Set<NodeId> {
  const closure = new Set<NodeId>();
  const pending = [root];
  while (pending.length) {
    const node = pending.pop()!;
    if (
      closure.has(node) ||
      !graph.has(node) ||
      (!CO_DEPLOYMENT_TYPES.has(node.split(':')[0]) && !policy.auraMembers.has(node))
    )
      continue;
    closure.add(node);
    pending.push(...graph.get(node)!);
    // Deploying an object carries its schema. Include decomposed fields even
    // when a code parser has not extracted every static schema reference.
    if (node.startsWith('CustomObject:')) {
      const prefix = `CustomField:${node.slice('CustomObject:'.length)}.`;
      for (const candidate of graph.keys()) if (candidate.startsWith(prefix)) pending.push(candidate);
    }
  }
  return closure;
}

function hasOtherCycle(nodes: Set<NodeId>, graph: DependencyGraph, policy: ViewOverridePolicy): boolean {
  // Retain the legacy LWC policy; newly admitted Aura requires proved View overrides.
  const canRemoveOverride = [...nodes].some((node) => node.startsWith('AuraDefinitionBundle:'))
    ? policy.isVerifiedOverride
    : isPageOverride;
  const remaining = new Set(nodes);
  let progress = true;
  while (progress && remaining.size) {
    progress = false;
    for (const node of remaining) {
      const blocked = [...graph.get(node)!].some((dep) => remaining.has(dep) && !canRemoveOverride(node, dep));
      if (!blocked) {
        remaining.delete(node);
        progress = true;
      }
    }
  }
  return remaining.size > 0;
}

function hasStrictInternalConstraint(nodes: Set<NodeId>, edges: readonly DependencyEdge[]): boolean {
  return edges.some(
    (edge) =>
      nodes.has(edge.from) &&
      nodes.has(edge.to) &&
      (edge.executionConstraint === 'must-exist-before' || edge.executionConstraint === 'activation-after')
  );
}

function canGroupClosure(
  closure: Set<NodeId>,
  graph: DependencyGraph,
  edges: readonly DependencyEdge[],
  policy: ViewOverridePolicy
): boolean {
  return (
    policy.isCompatibleClosure(closure) &&
    !hasOtherCycle(closure, graph, policy) &&
    !hasStrictInternalConstraint(closure, edges)
  );
}

function mergeOverlappingGroups(closure: Set<NodeId>, groups: Array<Set<NodeId>>): void {
  for (let index = groups.length - 1; index >= 0; index--) {
    if (![...groups[index]].some((member) => closure.has(member))) continue;
    for (const member of groups[index]) closure.add(member);
    groups.splice(index, 1);
  }
  groups.push(closure);
}

/** Preserve the reference graph; contract explicitly compatible Apex SCCs and
 * the empirically verified override pattern into indivisible Metadata API packages.
 * Unresolved external dependencies and unrelated cycles remain blocking.
 */
export function buildDeploymentUnits(graph: DependencyGraph, edges: readonly DependencyEdge[] = []): DeploymentUnits {
  const groups: Array<Set<NodeId>> = findApexCompilationUnits(graph, edges);
  const policy = createViewOverridePolicy(graph, edges);
  for (const [node, dependencies] of graph) {
    // Only a cycle needs atomic packaging. Acyclic activations follow normal prerequisite order.
    if (![...dependencies].some((dep) => isPageOverride(node, dep) && reachesObject(dep, node, graph))) continue;
    const closure = dependencyClosure(node, graph, policy);
    if (!canGroupClosure(closure, graph, edges, policy)) continue;
    // Validate the complete proposed union before changing existing groups.
    const overlapping = groups.filter((group) => [...group].some((member) => closure.has(member)));
    for (const group of overlapping) for (const member of group) closure.add(member);
    if (!canGroupClosure(closure, graph, edges, policy)) continue;
    mergeOverlappingGroups(closure, groups);
  }
  const members = new Map<NodeId, NodeId[]>();
  const unitByComponent = new Map<NodeId, NodeId>();
  for (const group of groups) {
    const sorted = [...group].sort();
    const representative = sorted.find((node) => node.startsWith('CustomObject:')) ?? sorted[0];
    members.set(representative, sorted);
    for (const member of sorted) unitByComponent.set(member, representative);
  }
  for (const node of graph.keys()) {
    if (unitByComponent.has(node)) continue;
    unitByComponent.set(node, node);
    members.set(node, [node]);
  }
  const projected: DependencyGraph = new Map([...members.keys()].map((node) => [node, new Set<NodeId>()]));
  for (const [node, dependencies] of graph) {
    const from = unitByComponent.get(node)!;
    for (const dependency of dependencies) {
      const to = unitByComponent.get(dependency) ?? dependency;
      if (from !== to || members.get(from)!.length === 1) projected.get(from)!.add(to);
    }
  }
  return { graph: projected, members, unitByComponent };
}
