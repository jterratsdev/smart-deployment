import type {
  ApexDependency,
  ApexDependencyBuckets,
  ApexLexicalContext,
  ApexReferenceDependencyExtraction,
  ApexSymbolExtraction,
} from './apex-class-parser-model.js';
import { buildDependency, isStandardClass } from './apex-class-names.js';
import { collectVariableBindings, hasVisibleBinding, maskApexStrings } from './apex-variable-bindings.js';

/**
 * Extract static method calls
 *
 * @ac US-013-AC-3: Extract static method calls
 */
export function extractStaticMethodCalls(code: string): ApexDependency[] {
  const staticCallPattern =
    /([a-zA-Z][a-zA-Z0-9_]*(?:\s*\.\s*[a-zA-Z][a-zA-Z0-9_]*)*)\s*\.\s*[a-zA-Z][a-zA-Z0-9_]*\s*\(/g;
  const withoutStrings = maskApexStrings(code);
  const bindings = collectVariableBindings(code);
  const matches = withoutStrings.matchAll(staticCallPattern);
  const dependencies: ApexDependency[] = [];
  const seen = new Set<string>();

  for (const match of matches) {
    // A match after a dot is a member of a preceding expression, not a class receiver.
    const prefix = withoutStrings.slice(0, match.index).trimEnd();
    if (prefix.endsWith('.') || /\bnew$/i.test(prefix)) continue;
    const className = match[1].replace(/\s+/g, '').replace(/\.class$/i, '');

    const receiver = className.split('.')[0];
    if (
      ['this', 'super'].includes(receiver.toLowerCase()) ||
      seen.has(className) ||
      isStandardClass(className) ||
      hasVisibleBinding(bindings, receiver, match.index)
    ) {
      continue;
    }

    seen.add(className);
    dependencies.push(buildDependency('static_method', className));
  }

  return dependencies;
}

/**
 * Extract object instantiations (new ClassName())
 *
 * @ac US-013-AC-4: Extract object instantiations
 */
export function extractInstantiations(code: string): ApexDependency[] {
  const newPattern = /\bnew\s+([a-zA-Z][a-zA-Z0-9_]*(?:\s*\.\s*[a-zA-Z][a-zA-Z0-9_]*)*)\s*(?:<[^>]+>)?\s*\(/gi;
  const matches = maskApexStrings(code).matchAll(newPattern);
  const dependencies: ApexDependency[] = [];
  const seen = new Set<string>();

  for (const match of matches) {
    const className = match[1].replace(/\s+/g, '');

    if (seen.has(className) || isStandardClass(className) || className.endsWith('__c')) {
      continue;
    }

    seen.add(className);
    dependencies.push(buildDependency('instantiation', className));
  }

  return dependencies;
}

/**
 * Extract variable declarations
 *
 * @ac US-013-AC-5: Extract variable declarations
 */
export function extractVariableDeclarations(code: string): ApexDependency[] {
  const dependencies: ApexDependency[] = [];
  const seen = new Set<string>();

  for (const binding of collectVariableBindings(code)) {
    const className = binding.typeName;
    const key = `${className ?? ''}:${binding.inheritedTypeOwner ?? ''}`;

    if (!className || seen.has(key) || isStandardClass(className)) {
      continue;
    }

    seen.add(key);
    dependencies.push({
      ...buildDependency('variable_declaration', className),
      ...(binding.inheritedTypeOwner ? { inheritedTypeOwner: binding.inheritedTypeOwner } : {}),
    });
  }

  return dependencies;
}

/**
 * Extract Type.forName() dynamic instantiation
 *
 * @ac US-013-AC-10: Handle Type.forName() dynamic instantiation
 */
function extractDynamicInstantiations(code: string): ApexDependency[] {
  const typeForNamePattern = /Type\.forName\s*\(\s*['"]([a-zA-Z][a-zA-Z0-9_.]*)['"][\s)]/g;
  const matches = code.matchAll(typeForNamePattern);
  const dependencies: ApexDependency[] = [];
  const seen = new Set<string>();

  for (const match of matches) {
    const className = match[1];

    if (seen.has(className) || isStandardClass(className)) {
      continue;
    }

    seen.add(className);
    dependencies.push(buildDependency('dynamic_instantiation', className));
  }

  return dependencies;
}

function extractSignatureDependencies(symbols: ApexSymbolExtraction): ApexDependency[] {
  const dependencies: ApexDependency[] = [];

  const extendedClasses = symbols.extendedClasses ?? (symbols.extendsClass ? [symbols.extendsClass] : []);
  for (const parent of extendedClasses) {
    if (!isStandardClass(parent)) dependencies.push(buildDependency('extends', parent));
  }

  for (const iface of symbols.implementsList) {
    if (!isStandardClass(iface)) {
      dependencies.push(buildDependency('implements', iface));
    }
  }

  return dependencies;
}

function extractReferenceDependencies(context: ApexLexicalContext): ApexReferenceDependencyExtraction {
  return {
    staticMethodCalls: extractStaticMethodCalls(context.cleanCode),
    instantiations: extractInstantiations(context.cleanCode),
    variableDeclarations: extractVariableDeclarations(context.cleanCode),
    dynamicInstantiations: extractDynamicInstantiations(context.cleanCode),
  };
}

export function flattenReferenceDependencies(
  referenceDependencies: ApexReferenceDependencyExtraction
): ApexDependency[] {
  return [
    ...referenceDependencies.staticMethodCalls,
    ...referenceDependencies.instantiations,
    ...referenceDependencies.variableDeclarations,
    ...referenceDependencies.dynamicInstantiations,
  ];
}

export function collectDependencyBuckets(
  context: ApexLexicalContext,
  symbols: ApexSymbolExtraction
): ApexDependencyBuckets {
  return {
    signatureDependencies: extractSignatureDependencies(symbols),
    referenceDependencies: extractReferenceDependencies(context),
  };
}

export function collectDependencies(
  dependencyBuckets: ApexDependencyBuckets,
  symbols: ApexSymbolExtraction
): ApexDependency[] {
  return [
    ...dependencyBuckets.signatureDependencies,
    ...flattenReferenceDependencies(dependencyBuckets.referenceDependencies),
  ].filter((dependency) => dependency.namespace !== undefined || !symbols.innerClasses.includes(dependency.className));
}
