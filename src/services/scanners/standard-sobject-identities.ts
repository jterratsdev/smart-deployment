/** Identity classification only: these objects still need local or target evidence. */
const standardSObjects = new Set([
  'Profile',
  'ContentVersion',
  'ContentDocumentLink',
  'User',
  'PermissionSet',
  'PermissionSetAssignment',
]);

// Salesforce Field Reference pages document these exact object names:
// https://developer.salesforce.com/docs/platform/field-reference/references/field-reference/salesforce-field-reference-profile.html
// https://developer.salesforce.com/docs/platform/field-reference/references/field-reference/salesforce-field-reference-contentversion.html
// https://developer.salesforce.com/docs/platform/field-reference/references/field-reference/salesforce-field-reference-contentdocumentlink.html
// https://developer.salesforce.com/docs/platform/field-reference/references/field-reference/salesforce-field-reference-user.html
export function isKnownStandardSObject(name: string): boolean {
  return standardSObjects.has(name);
}
