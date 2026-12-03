import type { ApexDependency, ApexDependencyType } from './apex-class-parser-model.js';

/**
 * Standard Apex classes that should be ignored
 */
const STANDARD_APEX_CLASSES = new Set([
  'System',
  'String',
  'Integer',
  'Boolean',
  'Date',
  'Datetime',
  'Time',
  'Decimal',
  'Double',
  'Long',
  'Id',
  'Blob',
  'Object',
  'List',
  'Set',
  'Map',
  'SObject',
  'Database',
  'Schema',
  'Test',
  'Limits',
  'ApexPages',
  'PageReference',
  'Trigger',
  'UserInfo',
  'EncodingUtil',
  'Metadata',
  'Site',
  'HttpCalloutMock',
  'WebServiceMock',
  'User',
  'PermissionSet',
  'PermissionSetAssignment',
  'Math',
  'Messaging',
  'Http',
  'HttpRequest',
  'HttpResponse',
  'RestRequest',
  'Queueable',
  'JsonParser',
  'JsonGenerator',
  'JSON',
  'Pattern',
  'Matcher',
  'Exception',
  'AuraHandledException',
  'DmlException',
  'QueryException',
  'NullPointerException',
  'TypeException',
  'CalloutException',
  'LimitException',
  'Assert',
  'Crypto',
  'Type',
]);
const STANDARD_APEX_CLASSES_LOWERCASE = new Set([...STANDARD_APEX_CLASSES].map((name) => name.toLowerCase()));
// Schema imports these platform types implicitly; match the complete name to preserve custom namespaces.
// https://developer.salesforce.com/docs/platform/apex-dev/references/apex-dev/apex-classes-schema-namespace-using.html
const IMPLICIT_SCHEMA_TYPES = new Set(['sobjecttype', 'sobjectfield', 'describesobjectresult', 'describefieldresult']);
// Exact documented Cache types; unknown members in this namespace remain dependencies.
const QUALIFIED_PLATFORM_TYPES = new Set([
  'cache.org',
  'cache.session',
  'cache.partition',
  'cache.orgpartition',
  'cache.sessionpartition',
]);

/**
 * Check if a class is a standard Apex class
 *
 * @ac US-013-AC-7: Ignore standard classes (System.*, etc.)
 */
export function isStandardClass(className: string): boolean {
  if (IMPLICIT_SCHEMA_TYPES.has(className.toLowerCase()) || QUALIFIED_PLATFORM_TYPES.has(className.toLowerCase())) {
    return true;
  }
  const [rootName] = className.split('.');
  const cleanName = className.includes('.') ? className.split('.').pop()! : className;

  if (
    STANDARD_APEX_CLASSES_LOWERCASE.has(rootName.toLowerCase()) ||
    (!className.includes('.') && STANDARD_APEX_CLASSES_LOWERCASE.has(cleanName.toLowerCase()))
  ) {
    return true;
  }

  if (
    cleanName.startsWith('System.') ||
    cleanName.startsWith('Database.') ||
    cleanName.startsWith('Schema.') ||
    cleanName.startsWith('Test.') ||
    cleanName.startsWith('ApexPages.')
  ) {
    return true;
  }

  return false;
}

/**
 * Extract namespace from a fully qualified class name
 *
 * @ac US-013-AC-8: Handle managed packages
 */
export function extractNamespace(className: string): {
  namespace?: string;
  cleanName: string;
  isManagedPackage: boolean;
} {
  const namespacePattern = /^([a-zA-Z][a-zA-Z0-9_]*?(?:__|\.))(.+)$/;
  const match = className.match(namespacePattern);

  if (match) {
    const namespace = match[1].replace(/__|\.$/g, '');
    const cleanName = match[2];
    const isManagedPackage = match[1].includes('__');

    return { namespace, cleanName, isManagedPackage };
  }

  return { cleanName: className, isManagedPackage: false };
}

export function buildDependency(type: ApexDependencyType, className: string): ApexDependency {
  const { namespace, cleanName, isManagedPackage } = extractNamespace(className);

  return {
    type,
    className: cleanName,
    namespace,
    isStandard: false,
    isManagedPackage,
  };
}
