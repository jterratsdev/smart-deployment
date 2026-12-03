import type { AuraDependencyDeclaration } from '../../parsers/aura-dependency-declarations.js';

const auraResourceTypes = new Set(['COMPONENT', 'EVENT', 'INTERFACE', 'APPLICATION']);

export function auraDeclarationReferences(owner: string, declaration: AuraDependencyDeclaration): string[] {
  const resource = declaration.resource.replace(/^markup:\/\//, '');
  const match = /^([A-Za-z][A-Za-z0-9_]*):([A-Za-z][A-Za-z0-9_]*)$/.exec(resource);
  return declaration.types.map((type) => {
    if (!match || (!auraResourceTypes.has(type) && type !== 'MODULE')) {
      return `AuraDeclaredResource:${owner}:${encodeURIComponent(type)}:${encodeURIComponent(declaration.resource)}`;
    }
    const [, namespace, name] = match;
    if (type === 'MODULE') return `LightningComponentBundle:${namespace === 'c' ? name : resource}`;
    return namespace === 'c' ? `AuraDefinitionBundle:${name}` : resource;
  });
}
