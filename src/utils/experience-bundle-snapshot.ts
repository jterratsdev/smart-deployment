import { createHash } from 'node:crypto';
import { lstat, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

export type ExperienceFile = { relativePath: string; content: string };
export type ExperienceSnapshot = { descriptor: string; resources: ExperienceFile[] };
export const isExperienceResource = (name: string): boolean =>
  /^(brandingSets|config|routes|themes|views)\/[A-Za-z0-9_][\w.-]*\.json$/.test(name);

export function supportsExperienceReference(name: string, reference: string): boolean {
  return (
    /^[A-Za-z]\w*$/.test(name) &&
    (reference === 'ExperienceConfiguration:' + name ||
      /^ExperienceComponent:(?:community_builder|community_byo|community_layout|community_login|experience_availability|forceChatter|forceCommunity|industries_service_excellence|salesforceIdentity|selfService|siteforce)%3A[A-Za-z]\w*$/.test(
        reference
      ))
  );
}

export async function readExperienceSnapshot(directory: string): Promise<ExperienceSnapshot> {
  const file = directory + '.site-meta.xml';
  if (!(await lstat(directory)).isDirectory() || !(await lstat(file)).isFile())
    throw new Error('Invalid ExperienceBundle source');
  const descriptor = await readFile(file, 'utf8');
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });
  const paths: string[] = [];
  for (const entry of entries) {
    if (entry.isDirectory()) continue;
    if (!entry.isFile()) throw new Error('Unsupported ExperienceBundle resource');
    paths.push(path.relative(directory, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'));
  }
  const resources = await Promise.all(
    paths.sort().map(async (relativePath) => ({
      relativePath,
      content: await readFile(path.join(directory, relativePath), 'utf8'),
    }))
  );
  return { descriptor, resources };
}
export function experienceDigest(snapshot: ExperienceSnapshot): string {
  return createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');
}
