import { readdir } from 'node:fs/promises';
import * as path from 'node:path';

const DESCRIPTOR_SUFFIX = '.document-meta.xml';

export function isDocumentContentPath(descriptor: string, candidate: string): boolean {
  if (!descriptor.endsWith(DESCRIPTOR_SUFFIX) || path.dirname(descriptor) !== path.dirname(candidate)) return false;
  const stem = path.basename(descriptor).slice(0, -DESCRIPTOR_SUFFIX.length);
  const name = path.basename(candidate);
  return name === stem || path.parse(name).name === stem;
}

/** Source-format Document descriptors omit the content extension. Never choose an ambiguous sibling. */
export async function resolveDocumentContentPath(descriptor: string): Promise<string> {
  if (!descriptor.endsWith(DESCRIPTOR_SUFFIX)) throw new Error('Expected Document source descriptor');
  const directory = path.dirname(descriptor);
  const entries = await readdir(directory, { withFileTypes: true });
  const matches = entries.filter(
    (entry) => entry.isFile() && isDocumentContentPath(descriptor, path.join(directory, entry.name))
  );
  if (matches.length !== 1) throw new Error('Document requires exactly one matching content file');
  return path.join(directory, matches[0].name);
}
