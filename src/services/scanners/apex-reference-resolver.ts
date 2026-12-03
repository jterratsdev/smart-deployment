import * as path from 'node:path';
import type { ApexDependency } from '../../parsers/apex-class-parser-model.js';
import type { MetadataDependencyReference } from '../../types/metadata.js';
import { isKnownStandardSObject } from './standard-sobject-identities.js';

export async function buildApexDependencyDetails(
  filePath: string,
  dependencies: readonly ApexDependency[],
  fileExists: (filePath: string) => Promise<boolean>
): Promise<MetadataDependencyReference[]> {
  const ids = await resolveApexReferences(filePath, dependencies, fileExists);
  const details = new Map<string, MetadataDependencyReference>();
  dependencies.forEach((dependency, index) => {
    const nodeId = ids[index];
    const canCompileTogether =
      nodeId.startsWith('ApexClass:') && !['extends', 'implements', 'dynamic_instantiation'].includes(dependency.type);
    const previous = details.get(nodeId);
    details.set(nodeId, {
      nodeId,
      kind: 'hard',
      source: 'parser',
      ...(nodeId.startsWith('CustomObject:') || nodeId.startsWith('CustomField:')
        ? { relation: 'schema-reference' as const }
        : {}),
      reason: [...new Set([previous?.reason, `Apex ${dependency.type} reference`].filter(Boolean))].join('; '),
      // Schema references use the separately validated object/page policy. They
      // are not evidence of Apex compilation compatibility or strict ordering.
      executionConstraint: !nodeId.startsWith('ApexClass:')
        ? 'unknown'
        : canCompileTogether && previous?.executionConstraint !== 'must-exist-before'
        ? 'same-transaction-allowed'
        : 'must-exist-before',
    });
  });
  return [...details.values()];
}

/** Bind parsed symbols to local definitions or exact documented object identities.
 * A package qualifier is not interchangeable with a local nested-class owner.
 */
export async function resolveApexReferences(
  filePath: string,
  dependencies: readonly ApexDependency[],
  fileExists: (filePath: string) => Promise<boolean>
): Promise<string[]> {
  const classes = filePath.endsWith('.trigger')
    ? path.join(path.dirname(path.dirname(filePath)), 'classes')
    : path.dirname(filePath);
  return Promise.all(
    dependencies.map(async (dependency) => {
      const { namespace, className, isManagedPackage } = dependency;
      if (namespace && ['c', 'mdt'].includes(className)) return `CustomObject:${namespace}__${className}`;
      if (namespace) {
        if (!isManagedPackage && (await fileExists(path.join(classes, `${namespace}.cls`))))
          return `ApexClass:${namespace}`;
        return `ApexClass:${namespace}${isManagedPackage ? '__' : '.'}${className}`;
      }
      if (await fileExists(path.join(classes, `${className}.cls`))) return `ApexClass:${className}`;
      if (isKnownStandardSObject(className)) return `CustomObject:${className}`;
      const objectFile = path.join(path.dirname(classes), 'objects', className, `${className}.object-meta.xml`);
      return (await fileExists(objectFile)) ? `CustomObject:${className}` : `ApexClass:${className}`;
    })
  );
}
