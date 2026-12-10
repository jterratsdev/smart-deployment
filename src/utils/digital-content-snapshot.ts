import { createHash } from 'node:crypto';
import { lstat, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { digitalExperienceSource } from './digital-experience-source.js';

export type DigitalContentSnapshot = { descriptor: string; content: string; workspaceXml: string };

export function digitalContentDigest(snapshot: DigitalContentSnapshot): string {
  return createHash('sha256')
    .update(JSON.stringify([snapshot.descriptor, snapshot.content, snapshot.workspaceXml]))
    .digest('hex');
}

/** Only complete two-file content items qualify; adding a variant invalidates earlier evidence. */
export async function readDigitalContentSnapshot(filePath: string): Promise<DigitalContentSnapshot> {
  const identity = digitalExperienceSource(filePath);
  if (
    identity?.type !== 'DigitalExperience' ||
    !/^site\/[A-Za-z]\w*\.sfdc_cms__(?:view|themeLayout)\/[A-Za-z]\w*$/.test(identity.name)
  )
    throw new Error('Unsupported native Digital Experience content identity');
  const files = (await readdir(identity.directory)).sort();
  if (files.length !== 2 || files[0] !== '_meta.json' || files[1] !== 'content.json')
    throw new Error('Digital Experience content resources changed or include unsupported variants');
  const workspace = path.dirname(path.dirname(identity.directory));
  const paths = [
    filePath,
    path.join(identity.directory, 'content.json'),
    path.join(workspace, `${path.basename(workspace)}.digitalExperience-meta.xml`),
  ];
  const contents = await Promise.all(
    paths.map(async (file) => {
      if (!(await lstat(file)).isFile()) throw new Error('Native Digital Experience validation requires regular files');
      return readFile(file, 'utf8');
    })
  );
  return { descriptor: contents[0], content: contents[1], workspaceXml: contents[2] };
}
