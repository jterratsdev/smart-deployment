import { XMLParser, XMLValidator } from 'fast-xml-parser';
import type { ValidationResult } from './xml-validation-types.js';

export type XmlElement = {
  name: string;
  text: string;
  children: XmlElement[];
};

/** Parse only after syntax validation; parser output stays behind this boundary. */
export function parseXmlDocument(content: string, result: ValidationResult): XmlElement | undefined {
  const validation = XMLValidator.validate(content);
  if (validation !== true) {
    result.errors.push({
      type: 'syntax',
      message: validation.err.msg,
      line: validation.err.line,
      column: validation.err.col,
      severity: 'error',
    });
    return undefined;
  }

  const parsed: unknown = new XMLParser({
    ignoreAttributes: true,
    removeNSPrefix: true,
    parseTagValue: false,
    ignoreDeclaration: true,
    ignorePiTags: true,
    processEntities: false,
  }).parse(content);
  const roots = elements(parsed);
  if (roots.length !== 1) {
    result.errors.push({ type: 'syntax', message: 'XML must contain exactly one root element', severity: 'error' });
    return undefined;
  }
  return roots[0];
}

function elements(value: unknown): XmlElement[] {
  if (value === null || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([name, child]: [string, unknown]) => {
    if (name.startsWith('#') || name.startsWith('?')) return [];
    const values: unknown[] = Array.isArray(child) ? child : [child];
    return values.map((entry) => ({ name, text: elementText(entry), children: elements(entry) }));
  });
}

function elementText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value !== null && typeof value === 'object' && '#text' in value && typeof value['#text'] === 'string') {
    return value['#text'];
  }
  return '';
}
