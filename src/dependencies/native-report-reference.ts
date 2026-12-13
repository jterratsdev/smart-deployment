export function nativeReportName(node: string): string | undefined {
  return /^Report:((?:unfiled\$public|[A-Za-z0-9_]\w*)(?:\/[A-Za-z0-9_]\w*)+)$/.exec(node)?.[1];
}

/** CheckOnly can attest platform columns, never local custom definitions or formula bodies. */
export function supportsNativeReportReference(reference: string): boolean {
  if (/^ReportSchema:[A-Za-z][A-Za-z0-9]*$/.test(reference)) return true;
  const match = /^ReportColumn:([A-Za-z]\w*):(.+)$/.exec(reference);
  if (!match) return false;
  const [, type, column] = match;
  if (!type.includes('__')) return /^[A-Z][A-Z0-9_]*$/.test(column) && !column.includes('__');
  return (
    type.endsWith('__c') &&
    !column.includes('__') &&
    /^[A-Za-z]\w*(?:\.[A-Za-z]\w*)*%24[A-Za-z]\w*(?:\.[A-Za-z]\w*)*$/.test(column)
  );
}
