import type { EmailTemplateMetadata } from '../../types/salesforce/email.js';

// Receiving_User can refer to Contact in Experience Cloud and User in workflow emails.
// Requiring both schemas avoids guessing the send-time recipient context.
const classicUserFields = new Map<string, readonly string[]>([
  ['{!Receiving_User.FirstName}', ['User.FirstName', 'Contact.FirstName']],
  ['{!Receiving_User.Username}', ['User.Username']],
  ['{!Sending_User.Name}', ['User.Name']],
]);

// These values come from the registration/verification transaction, before a User may exist.
const classicRegistrationFields = new Set([
  '{!HeadlessAuth.FirstName}',
  '{!HeadlessAuth.LastName}',
  '{!HeadlessAuth.Username}',
  '{!Verification.Code}',
  '{!EmailVerify.Url}',
  '{!Pwdless_New_User.FirstName}',
  '{!Pwdless_New_User.Username}',
  '{!ChgEmailVer.OldEmail}',
  '{!ChgEmailVer.NewEmail}',
  '{!ChgEmailVer.Url}',
]);

export function classicRegistrationMergeReferences(
  reference: string,
  metadata: Pick<EmailTemplateMetadata, 'type' | 'uiType'>
): string[] | undefined {
  if (metadata.type === 'visualforce' || metadata.uiType !== 'Aloha') return undefined;
  return classicRegistrationFields.has(reference) ? [] : undefined;
}

export function classicUserMergeReferences(
  reference: string,
  metadata: Pick<EmailTemplateMetadata, 'type' | 'uiType'>
): string[] | undefined {
  if (metadata.type === 'visualforce' || metadata.uiType !== 'Aloha') return undefined;
  const fields = classicUserFields.get(reference);
  return fields?.flatMap((field) => [`CustomObject:${field.split('.')[0]}`, `CustomField:${field}`]);
}
