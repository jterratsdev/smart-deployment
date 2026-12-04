import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { extractSingleXmlRoot, normalizeArray } from './parser-utils.js';

type ValueSetDefinition = {
  masterLabel?: string;
  sorted?: string;
  customValue?: Array<{ fullName?: string; label?: string; default?: string }>;
};

export function parseGlobalValueSet(xml: string): Set<string> {
  if (XMLValidator.validate(xml) !== true) throw new Error('Invalid GlobalValueSet XML');
  const parsed = new XMLParser({ parseTagValue: false }).parse(xml) as Record<string, unknown>;
  const definition = extractSingleXmlRoot<ValueSetDefinition>(parsed, 'GlobalValueSet');
  if (typeof definition.masterLabel !== 'string' || !definition.masterLabel.trim())
    throw new Error('GlobalValueSet requires masterLabel');
  if (!['true', 'false', '1', '0'].includes(definition.sorted ?? ''))
    throw new Error('GlobalValueSet requires boolean sorted');
  const names = new Set<string>();
  for (const value of normalizeArray(definition.customValue)) {
    if (
      typeof value.fullName !== 'string' ||
      !value.fullName.trim() ||
      names.has(value.fullName) ||
      typeof value.label !== 'string' ||
      !value.label.trim() ||
      !['true', 'false', '1', '0'].includes(value.default ?? '')
    )
      throw new Error('Invalid or duplicate GlobalValueSet customValue');
    names.add(value.fullName);
  }
  return new Set();
}
