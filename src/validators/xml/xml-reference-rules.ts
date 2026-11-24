import type { XmlElement } from './xml-document.js';
import type { ValidationResult } from './xml-validation-types.js';

const RESERVED_KEYWORDS = new Set([
  'abstract',
  'activate',
  'and',
  'any',
  'array',
  'as',
  'asc',
  'autonomous',
  'begin',
  'bigdecimal',
  'blob',
  'break',
  'bulk',
  'by',
  'case',
  'cast',
  'catch',
  'char',
  'class',
  'collect',
  'commit',
  'const',
  'continue',
  'convertcurrency',
  'decimal',
  'default',
  'delete',
  'desc',
  'do',
  'else',
  'end',
  'enum',
  'exception',
  'exit',
  'export',
  'extends',
  'false',
  'final',
  'finally',
  'float',
  'for',
  'from',
  'future',
  'global',
  'goto',
  'group',
  'having',
  'hint',
  'if',
  'implements',
  'import',
  'in',
  'inner',
  'insert',
  'instanceof',
  'int',
  'interface',
  'into',
  'join',
  'like',
  'limit',
  'list',
  'long',
  'loop',
  'map',
  'merge',
  'new',
  'not',
  'null',
  'nulls',
  'number',
  'object',
  'of',
  'on',
  'or',
  'outer',
  'override',
  'package',
  'parallel',
  'pragma',
  'private',
  'protected',
  'public',
  'retrieve',
  'return',
  'rollback',
  'select',
  'set',
  'short',
  'sort',
  'static',
  'super',
  'switch',
  'synchronized',
  'system',
  'testmethod',
  'then',
  'this',
  'throw',
  'transaction',
  'trigger',
  'true',
  'try',
  'type',
  'undelete',
  'update',
  'upsert',
  'using',
  'virtual',
  'void',
  'webservice',
  'when',
  'where',
  'while',
]);

export function validateReferences(document: XmlElement, result: ValidationResult): void {
  for (const child of document.children) {
    validateReferences(child, result);
    if (['field', 'object', 'class'].includes(child.name)) {
      const reference = child.text;
      const type = child.name;

      const namePattern =
        type === 'field' ? /^[a-zA-Z][a-zA-Z0-9_]*(?:\.[a-zA-Z][a-zA-Z0-9_]*)?$/ : /^[a-zA-Z][a-zA-Z0-9_]*$/;
      if (!namePattern.test(reference)) {
        result.errors.push({
          type: 'reference',
          message: `Invalid ${type} name: ${reference}`,
          severity: 'warning',
        });
      }

      // Apex keywords do not constrain metadata identifiers such as Case or Type.
      if (type === 'class' && RESERVED_KEYWORDS.has(reference.toLowerCase())) {
        result.errors.push({
          type: 'reference',
          message: `Reserved keyword used as ${type} name: ${reference}`,
          severity: 'error',
        });
      }
    }
  }
}

export function generateSuggestions(result: ValidationResult): void {
  for (const error of result.errors) {
    if (error.type === 'reference' && error.message.includes('Invalid')) {
      const match = error.message.match(/: (.+)$/);
      if (!match) {
        continue;
      }

      result.suggestions.push({
        issue: error.message,
        fix: `Rename to: ${suggestFixedName(match[1])}`,
        autoFixable: false,
      });
    }
  }
}

function suggestFixedName(invalidName: string): string {
  let fixed = invalidName.replace(/[^a-zA-Z0-9_]/g, '_');

  if (!/^[a-zA-Z]/.test(fixed)) {
    fixed = `Field_${fixed}`;
  }

  return fixed;
}
