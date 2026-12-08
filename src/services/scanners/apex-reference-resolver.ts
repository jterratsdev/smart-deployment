import * as path from 'node:path';
import type { ApexDependency } from '../../parsers/apex-class-parser-model.js';
import type { MetadataDependencyReference } from '../../types/metadata.js';
import { mergeExecutionConstraint } from '../../dependencies/graph-edge-provenance.js';
import type { ExecutionConstraint } from '../../types/reference-resolution.js';
import { isKnownStandardSObject } from './standard-sobject-identities.js';

function compilationConstraint(nodeId: string, dependency: ApexDependency): ExecutionConstraint {
  if (!nodeId.startsWith('ApexClass:')) return 'unknown';
  if (dependency.type === 'dynamic_instantiation') return 'must-exist-before';
  if (dependency.type === 'extends' || dependency.type === 'implements') return 'compile-order';
  return 'same-transaction-allowed';
}

async function resolveStaticReceiver(
  classes: string,
  dependency: ApexDependency,
  fileExists: (filePath: string) => Promise<boolean>,
  schemaObjectNames: ReadonlySet<string> = new Set()
): Promise<string | undefined> {
  if (dependency.type !== 'static_method' || !dependency.namespace) return undefined;
  const qualified = `${dependency.namespace}${dependency.isManagedPackage ? '__' : '.'}${dependency.className}`;
  const segments = qualified.split('.');
  const [owner, member] = segments;
  if (!member) return undefined;
  if (await fileExists(path.join(classes, `${owner}.cls`))) return `ApexClass:${owner}`;
  if (owner.toLowerCase() === 'page' && segments.length === 2) return `VisualforcePage:${member}`;
  const objectFile = path.join(path.dirname(classes), 'objects', owner, `${owner}.object-meta.xml`);
  if (!schemaObjectNames.has(owner) && !isKnownStandardSObject(owner) && !(await fileExists(objectFile)))
    return undefined;
  if (member.toLowerCase() === 'fields' && segments.length === 3) return `CustomField:${owner}.${segments[2]}`;
  if (segments.length !== 2) return undefined;
  return member.toLowerCase() === 'sobjecttype' ? `CustomObject:${owner}` : `CustomField:${owner}.${member}`;
}

export async function buildApexDependencyDetails(
  filePath: string,
  dependencies: readonly ApexDependency[],
  fileExists: (filePath: string) => Promise<boolean>,
  schemaObjectNames: ReadonlySet<string> = new Set()
): Promise<MetadataDependencyReference[]> {
  const ids = await resolveApexReferences(filePath, dependencies, fileExists, schemaObjectNames);
  const details = new Map<string, MetadataDependencyReference>();
  dependencies.forEach((dependency, index) => {
    const nodeId = ids[index];
    const constraint = compilationConstraint(nodeId, dependency);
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
      executionConstraint: previous ? mergeExecutionConstraint(previous.executionConstraint, constraint) : constraint,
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
  fileExists: (filePath: string) => Promise<boolean>,
  schemaObjectNames: ReadonlySet<string> = new Set()
): Promise<string[]> {
  const classes = filePath.endsWith('.trigger')
    ? path.join(path.dirname(path.dirname(filePath)), 'classes')
    : path.dirname(filePath);
  return Promise.all(
    dependencies.map(async (dependency) => {
      const { namespace, className, isManagedPackage } = dependency;
      const qualified = namespace ? `${namespace}${isManagedPackage ? '__' : '.'}${className}` : className;
      if (await fileExists(path.join(classes, `${qualified}.cls`))) return `ApexClass:${qualified}`;
      if (schemaObjectNames.has(qualified)) return `CustomObject:${qualified}`;
      const objectFile = path.join(path.dirname(classes), 'objects', qualified, `${qualified}.object-meta.xml`);
      if (await fileExists(objectFile)) return `CustomObject:${qualified}`;
      if (namespace && ['c', 'mdt'].includes(className)) return `CustomObject:${namespace}__${className}`;
      const receiver = await resolveStaticReceiver(classes, dependency, fileExists, schemaObjectNames);
      if (receiver) return receiver;
      if (namespace) {
        if (!isManagedPackage && (await fileExists(path.join(classes, `${namespace}.cls`))))
          return `ApexClass:${namespace}`;
        return `ApexClass:${namespace}${isManagedPackage ? '__' : '.'}${className}`;
      }
      if (schemaObjectNames.has(className) || isKnownStandardSObject(className)) return `CustomObject:${className}`;
      return `ApexClass:${className}`;
    })
  );
}
