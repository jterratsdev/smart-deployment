/** Normalize the case-sensitive 15-character identity to Salesforce's 18-character form. */
export function normalizeLifecycleOrgId(value: string): string {
  if (!/^00D[A-Za-z0-9]{12}(?:[A-Za-z0-9]{3})?$/u.test(value)) throw new Error('Target org identity is invalid.');
  const id = value.slice(0, 15);
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ012345';
  const suffix = [0, 5, 10]
    .map((offset) => {
      let bits = 0;
      for (let index = 0; index < 5; index += 1) {
        if (/[A-Z]/u.test(id[offset + index])) bits += 2 ** index;
      }
      return alphabet[bits];
    })
    .join('');
  return `${id}${suffix}`;
}
