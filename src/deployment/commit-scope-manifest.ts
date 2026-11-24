import type { NodeId } from '../types/dependency.js';
import type { CommitScopeGitChange } from './commit-scope-service.js';

export type CommitScopeManifest = {
  schemaVersion?: 1;
  commits?: string[];
  generatedAt?: string;
  changes?: CommitScopeGitChange[];
  scope?: {
    changedComponents?: string[];
    dependencyComponents?: string[];
    explicitComponents?: string[];
    includedComponents?: string[];
    ignoredComponents?: string[];
  };
  includeComponents?: string[];
  stories?: Array<{
    id?: string;
    key?: string;
    commits?: string[];
    includeComponents?: string[];
  }>;
};

type ManifestScope = {
  changedComponents: NodeId[];
  dependencyComponents: NodeId[];
  explicitComponents: NodeId[];
  includedComponents: NodeId[];
  hasIncludedComponentContract: boolean;
};

export function resolveManifestScope(
  manifest: CommitScopeManifest,
  knownComponents: ReadonlySet<NodeId>
): ManifestScope | undefined {
  const scope = manifest.scope;
  if (scope !== undefined && (!scope || typeof scope !== 'object' || Array.isArray(scope))) {
    throw new Error('Commit scope manifest: scope must be an object.');
  }
  const read = (values: unknown, field: string): NodeId[] => parseComponentIds(values, field, knownComponents);
  const changedComponents = read(scope?.changedComponents, 'scope.changedComponents');
  const dependencyComponents = read(scope?.dependencyComponents, 'scope.dependencyComponents');
  const ignoredComponents = read(scope?.ignoredComponents, 'scope.ignoredComponents');
  const explicitComponents = [
    ...new Set([
      ...read(scope?.explicitComponents, 'scope.explicitComponents'),
      ...read(manifest.includeComponents, 'includeComponents'),
      ...(manifest.stories ?? []).flatMap((story, index) =>
        read(story.includeComponents, `stories[${index}].includeComponents`)
      ),
    ]),
  ].sort();
  const hasIncludedComponentContract = scope !== undefined && Object.hasOwn(scope, 'includedComponents');
  const includedComponents = read(scope?.includedComponents, 'scope.includedComponents');
  if (hasIncludedComponentContract) {
    validateBoundary(includedComponents, {
      changedComponents,
      dependencyComponents,
      explicitComponents,
      ignoredComponents,
    });
  } else if (
    scope &&
    ['changedComponents', 'dependencyComponents', 'ignoredComponents'].some((field) => Object.hasOwn(scope, field))
  ) {
    throw new Error(
      'Commit scope manifest: scope.includedComponents is required with changed, dependency, or ignored components.'
    );
  }
  if (!hasIncludedComponentContract && !explicitComponents.length) return undefined;
  return {
    changedComponents,
    dependencyComponents,
    explicitComponents,
    includedComponents,
    hasIncludedComponentContract,
  };
}

function parseComponentIds(values: unknown, field: string, known: ReadonlySet<NodeId>): NodeId[] {
  if (values === undefined) return [];
  if (!Array.isArray(values)) throw new Error(`Commit scope manifest: ${field} must be an array of component IDs.`);
  const ids = values.map((value: unknown) => {
    if (typeof value !== 'string' || !/^[A-Za-z][A-Za-z0-9]*:[^:]+$/.test(value.trim())) {
      throw new Error(`Commit scope manifest: invalid component ID in ${field}; expected MetadataType:FullName.`);
    }
    const id = value.trim();
    if (!known.has(id))
      throw new Error(
        `Commit scope manifest: unknown component ${id} in ${field}; it is absent from the scanned project.`
      );
    return id;
  });
  return [...new Set(ids)].sort();
}

function validateBoundary(
  included: NodeId[],
  declarations: Omit<ManifestScope, 'includedComponents' | 'hasIncludedComponentContract'> & {
    ignoredComponents: NodeId[];
  }
): void {
  const boundary = new Set(included);
  for (const [field, ids] of Object.entries(declarations)) {
    for (const id of ids) {
      if (field === 'ignoredComponents' ? boundary.has(id) : !boundary.has(id)) {
        throw new Error(`Commit scope manifest: ${field} contains ${id}, contradicting scope.includedComponents.`);
      }
    }
  }
}
