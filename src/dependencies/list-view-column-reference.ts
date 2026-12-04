import { createHash } from 'node:crypto';

export function listViewColumnsDigest(columns: readonly string[]): string {
  return createHash('sha256').update(JSON.stringify(columns)).digest('hex');
}

export function listViewColumnReference(fullName: string, columns: readonly string[], index: number): string {
  return `ListViewColumn:${fullName}:${index}:${encodeURIComponent(columns[index])}:${listViewColumnsDigest(columns)}`;
}

export function parseListViewColumnReference(
  reference: string
): { fullName: string; owner: string; index: number; alias: string; digest: string } | undefined {
  const match = /^ListViewColumn:([A-Za-z]\w*)\.([A-Za-z]\w*):(0|[1-9]\d*):([^:]+):([a-f0-9]{64})$/.exec(reference);
  if (!match || !Number.isSafeInteger(Number(match[3]))) return undefined;
  try {
    return {
      fullName: `${match[1]}.${match[2]}`,
      owner: match[1],
      index: Number(match[3]),
      alias: decodeURIComponent(match[4]),
      digest: match[5],
    };
  } catch {
    return undefined;
  }
}
