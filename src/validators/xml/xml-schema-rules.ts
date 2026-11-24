import type { XmlElement } from './xml-document.js';
import type { MetadataValidationType, ValidationResult } from './xml-validation-types.js';

const SOURCE_SUFFIXES: ReadonlyArray<readonly [string, MetadataValidationType]> = [
  ['.cls', 'ApexClass'],
  ['.trigger', 'ApexTrigger'],
  ['.object', 'CustomObject'],
  ['.field', 'CustomField'],
  ['.recordType', 'RecordType'],
  ['.webLink', 'WebLink'],
  ['.profile', 'Profile'],
  ['.permissionset', 'PermissionSet'],
];

export function detectMetadataType(filePath: string): MetadataValidationType {
  const filename = filePath.replace(/\\/g, '/').split('/').pop() ?? '';
  return SOURCE_SUFFIXES.find(([suffix]) => filename.endsWith(`${suffix}-meta.xml`))?.[1] ?? 'Unknown';
}

/** Selected source-format checks only; Salesforce remains the schema authority. */
export function validateSchema(document: XmlElement, filePath: string, result: ValidationResult): void {
  const metadataType = detectMetadataType(filePath);
  if (metadataType === 'Unknown') return;
  if (document.name !== metadataType) {
    result.errors.push({
      type: 'schema',
      message: `Expected ${metadataType} root element, found ${document.name}`,
      severity: 'error',
    });
    return;
  }
  if (metadataType === 'ApexClass' || metadataType === 'ApexTrigger') {
    requireChild(document, 'status', result);
  }
  // Retrieved standard objects are customization fragments and need no label.
  if (metadataType === 'CustomObject' && /__(?:c|mdt|e|b|x)\.object-meta\.xml$/.test(filePath)) {
    requireChild(document, 'label', result);
    if (!document.children.some((child) => child.name === 'pluralLabel' || child.name === 'customSettingsType')) {
      result.warnings.push({
        message: 'Missing pluralLabel field',
        suggestion: 'Add pluralLabel for better user experience',
      });
    }
  }
}

function requireChild(document: XmlElement, name: string, result: ValidationResult): void {
  if (!document.children.some((child) => child.name === name)) {
    result.errors.push({ type: 'schema', message: `Missing required field: ${name}`, severity: 'error' });
  }
}
