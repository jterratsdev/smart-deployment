/** Preserve permission-only fields separately from queryable API field identities. */
export function permissionFieldIdentity(field: string): string {
  if (field === 'Idea.Attachment') return 'PermissionField:Idea.Attachment';
  return field === 'Case.ClosedOnCreate' ? 'Case.IsClosedOnCreate' : field;
}
