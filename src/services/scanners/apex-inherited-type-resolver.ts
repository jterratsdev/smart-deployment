import * as path from 'node:path';
import type { ApexDependency } from '../../parsers/apex-class-parser-model.js';
import { removeComments } from '../../parsers/apex-class-lexical.js';
import { collectApexTypeScopes } from '../../parsers/apex-variable-bindings.js';
import type { ScannerContext } from './code-metadata-scanner.js';

/** Bind only directly declared, accessible nested types in a local superclass. */
export async function bindInheritedApexTypes(
  filePath: string,
  dependencies: readonly ApexDependency[],
  context: ScannerContext,
  localTypeNames: readonly string[] = []
): Promise<ApexDependency[]> {
  const parents = new Map<string, Promise<ReturnType<typeof collectApexTypeScopes>>>();
  return Promise.all(
    dependencies.map(async (dependency) => {
      const parent = dependency.inheritedTypeOwner;
      if (localTypeNames.some((name) => name.toLowerCase() === parent?.toLowerCase())) return dependency;
      if (
        dependency.type !== 'variable_declaration' ||
        dependency.namespace !== undefined ||
        !parent ||
        !/^[A-Za-z]\w*$/.test(parent)
      )
        return dependency;
      const parentPath = path.join(path.dirname(filePath), `${parent}.cls`);
      if (context.shouldIgnore(parentPath) || !(await context.fileExists(parentPath))) return dependency;
      if (!parents.has(parent))
        parents.set(
          parent,
          context.readFile(parentPath, 'utf-8').then((code) => collectApexTypeScopes(removeComments(code)))
        );
      const scopes = await parents.get(parent)!;
      const outer = scopes.find(
        (scope) =>
          scope.name.toLowerCase() === parent.toLowerCase() &&
          !scopes.some((owner) => owner.start < scope.start && scope.end < owner.end)
      );
      if (!outer) return dependency;
      const matches = scopes.filter(
        (scope) =>
          scope.name.toLowerCase() === dependency.className.toLowerCase() &&
          ['public', 'global'].includes(scope.access ?? '') &&
          scopes.find((owner) => owner.start < scope.start && scope.end < owner.end) === outer
      );
      return matches.length === 1 ? { ...dependency, namespace: parent, isManagedPackage: false } : dependency;
    })
  );
}
