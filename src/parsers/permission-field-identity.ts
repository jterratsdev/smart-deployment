/** Permission metadata uses ClosedOnCreate for the Case API field IsClosedOnCreate. */
export function permissionFieldIdentity(field: string): string {
  return field === 'Case.ClosedOnCreate' ? 'Case.IsClosedOnCreate' : field;
}
