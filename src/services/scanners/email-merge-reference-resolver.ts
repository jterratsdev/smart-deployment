import type { EmailTemplateMetadata } from '../../types/salesforce/email.js';

// Receiving_User can refer to Contact in Experience Cloud and User in workflow emails.
// Requiring both schemas avoids guessing the send-time recipient context.
const classicUserFields = new Map<string, readonly string[]>([
  ['{!Receiving_User.FirstName}', ['User.FirstName', 'Contact.FirstName']],
  ['{!Receiving_User.Username}', ['User.Username']],
  ['{!Sending_User.Name}', ['User.Name']],
]);

export function classicUserMergeReferences(
  reference: string,
  metadata: Pick<EmailTemplateMetadata, 'type' | 'uiType'>
): string[] | undefined {
  if (metadata.type === 'visualforce' || metadata.uiType !== 'Aloha') return undefined;
  const fields = classicUserFields.get(reference);
  return fields?.flatMap((field) => [`CustomObject:${field.split('.')[0]}`, `CustomField:${field}`]);
}
