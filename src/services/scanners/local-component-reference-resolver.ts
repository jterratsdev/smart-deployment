import type { MetadataComponent, MetadataDependencyReference } from '../../types/metadata.js';

const LOCAL_REFERENCE_PREFIX = 'LightningComponent:';

export function localComponentReference(name: string): string {
  return name.includes(':') && !name.startsWith('c:') ? name : `${LOCAL_REFERENCE_PREFIX}${name}`;
}

/** Resolve against scanned source, so ignored files never become positive inventory evidence. */
export function resolveLocalComponentReferences(components: readonly MetadataComponent[]): MetadataComponent[] {
  const inventory = new Map<string, Set<string>>();
  for (const component of components) {
    if (component.type !== 'AuraDefinitionBundle' && component.type !== 'LightningComponentBundle') continue;
    if (!inventory.has(component.name)) inventory.set(component.name, new Set());
    inventory.get(component.name)!.add(`${component.type}:${component.name}`);
  }
  return components.map((component) => {
    if (component.type === 'ExperienceBundle') {
      const dependencies = new Set(
        [...component.dependencies].map((ref) => {
          const match = /^ExperienceComponent:c%3A([A-Za-z]\w*)$/.exec(ref);
          const candidates = match ? [...(inventory.get(match[1]) ?? [])] : [];
          return candidates.length === 1 ? candidates[0] : ref;
        })
      );
      return { ...component, dependencies };
    }
    if (component.type !== 'FlexiPage' && component.type !== 'AuraDefinitionBundle') return component;
    const details = completeDependencyDetails(component);
    const resolved = details.map((detail) => resolveReference(detail, inventory));
    return {
      ...component,
      dependencies: new Set(resolved.map((detail) => detail.nodeId)),
      dependencyDetails: resolved,
    };
  });
}

function completeDependencyDetails(component: MetadataComponent): MetadataDependencyReference[] {
  const details = [...(component.dependencyDetails ?? [])];
  const described = new Set(details.map((detail) => detail.nodeId));
  for (const nodeId of component.dependencies) {
    if (!described.has(nodeId)) {
      details.push({ nodeId, kind: component.optionalDependencies?.has(nodeId) ? 'soft' : 'hard', source: 'parser' });
    }
  }
  return details;
}

function resolveReference(
  detail: MetadataDependencyReference,
  inventory: ReadonlyMap<string, ReadonlySet<string>>
): MetadataDependencyReference {
  if (!detail.nodeId.startsWith(LOCAL_REFERENCE_PREFIX)) return detail;
  const raw = detail.nodeId.slice(LOCAL_REFERENCE_PREFIX.length);
  const name = raw.replace(/^c:/, '');
  const candidates = [...(inventory.get(name) ?? [])];
  if (candidates.length === 1) {
    return {
      ...detail,
      nodeId: candidates[0],
      reason: resolutionReason(detail, `Component ${raw} resolved against local bundle inventory.`),
    };
  }
  return {
    ...detail,
    reason: resolutionReason(
      detail,
      candidates.length
        ? `Component ${raw} is ambiguous: both Aura and LWC definitions exist in scanned source.`
        : `Component ${raw} has no Aura or LWC definition in scanned source.`
    ),
  };
}

function resolutionReason(detail: MetadataDependencyReference, resolution: string): string {
  return detail.reason ? `${detail.reason} ${resolution}` : resolution;
}
