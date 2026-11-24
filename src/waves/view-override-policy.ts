import type { DependencyEdge, DependencyGraph, NodeId } from '../types/dependency.js';
import type { MetadataDependencyRelation } from '../types/reference-resolution.js';

export type ViewOverridePolicy = {
  auraMembers: ReadonlySet<NodeId>;
  isVerifiedOverride: (from: NodeId, to: NodeId) => boolean;
  isCompatibleClosure: (members: ReadonlySet<NodeId>) => boolean;
};

/** New Aura units require semantic parser evidence, not names or endpoint types alone. */
export function createViewOverridePolicy(graph: DependencyGraph, edges: readonly DependencyEdge[]): ViewOverridePolicy {
  const evidence = new Map<NodeId, Map<NodeId, DependencyEdge[]>>();
  for (const edge of edges) {
    if (!evidence.has(edge.from)) evidence.set(edge.from, new Map());
    const targets = evidence.get(edge.from)!;
    targets.set(edge.to, [...(targets.get(edge.to) ?? []), edge]);
  }
  const proves = (from: NodeId, to: NodeId, relation: MetadataDependencyRelation): boolean => {
    const references = evidence.get(from)?.get(to);
    return Boolean(
      graph.get(from)?.has(to) &&
        references?.length &&
        references.every(
          (edge) =>
            edge.source === 'parser' &&
            edge.type === 'hard' &&
            edge.relation === relation &&
            !['must-exist-before', 'activation-after', 'runtime-only'].includes(edge.executionConstraint ?? '')
        )
    );
  };
  const isVerifiedOverride = (from: NodeId, to: NodeId): boolean =>
    from.startsWith('CustomObject:') && to.startsWith('FlexiPage:') && proves(from, to, 'view-override');
  const auraMembers = new Set<NodeId>();
  for (const [object, dependencies] of graph) {
    for (const page of dependencies) {
      if (!isVerifiedOverride(object, page)) continue;
      for (const bundle of graph.get(page) ?? []) {
        if (!bundle.startsWith('AuraDefinitionBundle:') || !proves(page, bundle, 'page-component')) continue;
        if (hasSchemaController(object, bundle, graph, proves)) auraMembers.add(bundle);
      }
    }
  }
  return {
    auraMembers,
    isVerifiedOverride,
    isCompatibleClosure: (members): boolean =>
      ![...members].some((node) => node.startsWith('AuraDefinitionBundle:')) ||
      [...members].every((from) =>
        [...(graph.get(from) ?? [])]
          .filter((to) => members.has(to))
          .every((to) => isCompatibleInternalEdge(from, to, proves))
      ),
  };
}

function isCompatibleInternalEdge(
  from: NodeId,
  to: NodeId,
  proves: (from: NodeId, to: NodeId, relation: MetadataDependencyRelation) => boolean
): boolean {
  const fromType = from.split(':')[0];
  const toType = to.split(':')[0];
  if (fromType === 'CustomObject' && toType === 'FlexiPage') return proves(from, to, 'view-override');
  if (fromType === 'FlexiPage' && toType === 'AuraDefinitionBundle') return proves(from, to, 'page-component');
  if (fromType === 'AuraDefinitionBundle' && toType === 'ApexClass') return proves(from, to, 'aura-controller');
  if (fromType === 'ApexClass' && ['CustomObject', 'CustomField'].includes(toType))
    return proves(from, to, 'schema-reference');
  if (
    fromType === 'CustomField' &&
    toType === 'CustomObject' &&
    from.startsWith(`CustomField:${to.slice('CustomObject:'.length)}.`)
  )
    return proves(from, to, 'schema-reference');
  // A valid route for one page must not launder a child/extends/reverse Aura relation elsewhere.
  return fromType !== 'AuraDefinitionBundle' && toType !== 'AuraDefinitionBundle';
}

function hasSchemaController(
  object: NodeId,
  bundle: NodeId,
  graph: DependencyGraph,
  proves: (from: NodeId, to: NodeId, relation: MetadataDependencyRelation) => boolean
): boolean {
  const ownFieldPrefix = `CustomField:${object.slice('CustomObject:'.length)}.`;
  return [...(graph.get(bundle) ?? [])].some(
    (controller) =>
      controller.startsWith('ApexClass:') &&
      proves(bundle, controller, 'aura-controller') &&
      [...(graph.get(controller) ?? [])].some(
        (schema) =>
          proves(controller, schema, 'schema-reference') &&
          (schema === object || (schema.startsWith(ownFieldPrefix) && proves(schema, object, 'schema-reference')))
      )
  );
}
