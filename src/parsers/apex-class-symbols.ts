import type { ApexLexicalContext, ApexSymbolExtraction } from './apex-class-parser-model.js';
import { extractNamespace } from './apex-class-names.js';
import { maskApexStrings, maskInlineQueries } from './apex-variable-bindings.js';

/**
 * Extract extends relationship
 *
 * @ac US-013-AC-1: Extract extends relationships
 */
function extractExtends(code: string): Array<{ owner: string; parent: string }> {
  const extendsPattern = /\bclass\s+(\w+)\s+extends\s+([a-zA-Z][a-zA-Z0-9_<>.,\s]*?)(?:\s+implements|\s*\{)/gi;
  return [...code.matchAll(extendsPattern)].map((match) => ({
    owner: match[1],
    parent: match[2].replace(/<.*?>/g, '').trim(),
  }));
}

/**
 * Extract implements relationships
 *
 * @ac US-013-AC-2: Extract implements relationships
 */
function extractImplements(code: string): string[] {
  const implementsPattern = /implements\s+([a-zA-Z][a-zA-Z0-9_<>.,\s]+?)(?:\s*\{)/gi;
  const matches = code.matchAll(implementsPattern);
  const interfaces: string[] = [];

  for (const match of matches) {
    const interfaceList = match[1].split(',');
    for (const iface of interfaceList) {
      const cleanInterface = iface.replace(/<.*?>/g, '').trim();
      if (cleanInterface && !interfaces.includes(cleanInterface)) {
        interfaces.push(cleanInterface);
      }
    }
  }

  return interfaces;
}

/**
 * Extract inner classes
 *
 * @ac US-013-AC-6: Handle inner classes
 */
function extractInnerClasses(code: string, outerClassName: string): string[] {
  const innerClassPattern = /\b(?:class|interface|enum)\s+([a-zA-Z][a-zA-Z0-9_]*)\s*(?:extends|implements|\{)/gi;
  const matches = code.matchAll(innerClassPattern);
  const innerClasses: string[] = [];

  for (const match of matches) {
    const className = match[1];

    if (className !== outerClassName && !innerClasses.includes(className)) {
      innerClasses.push(className);
    }
  }

  return innerClasses;
}

export function extractSymbols(context: ApexLexicalContext): ApexSymbolExtraction {
  const { namespace } = extractNamespace(context.className);
  const declarations = maskInlineQueries(maskApexStrings(context.cleanCode));
  const inheritance = extractExtends(declarations);

  return {
    namespace,
    extendsClass: inheritance.find(({ owner }) => owner.toLowerCase() === context.className.toLowerCase())?.parent,
    extendedClasses: [...new Set(inheritance.map(({ parent }) => parent))],
    implementsList: extractImplements(declarations),
    innerClasses: extractInnerClasses(declarations, context.className),
  };
}
