import { createHash } from 'node:crypto';
import { lstat, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { digitalExperienceSource } from './digital-experience-source.js';
import { parseDigitalStylesFile } from '../parsers/digital-styles-parser.js';
import { nativeDigitalContentIdentity } from './native-digital-content-identity.js';

export type DigitalContentSnapshot = {
  descriptor: string;
  content: string;
  workspaceXml: string;
  stylesheet?: { fileName: string; content: string };
};

export function digitalContentDigest(snapshot: DigitalContentSnapshot): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        snapshot.descriptor,
        snapshot.content,
        snapshot.workspaceXml,
        ...(snapshot.stylesheet ? [snapshot.stylesheet.fileName, snapshot.stylesheet.content] : []),
      ])
    )
    .digest('hex');
}

/** Exact resource inventory is part of the proof, including the CSS payload for styles. */
export async function readDigitalContentSnapshot(filePath: string): Promise<DigitalContentSnapshot> {
  const identity = digitalExperienceSource(filePath);
  if (identity?.type !== 'DigitalExperience' || !nativeDigitalContentIdentity(identity.name))
    throw new Error('Unsupported native Digital Experience content identity');
  const workspace = path.dirname(path.dirname(identity.directory));
  const paths = [
    filePath,
    path.join(identity.directory, 'content.json'),
    path.join(workspace, `${path.basename(workspace)}.digitalExperience-meta.xml`),
  ];
  const contents = await Promise.all(paths.map(readRegularFile));
  const snapshot: DigitalContentSnapshot = { descriptor: contents[0], content: contents[1], workspaceXml: contents[2] };
  const style = identity.name.includes('.sfdc_cms__styles/')
    ? parseDigitalStylesFile(snapshot.descriptor, snapshot.content)
    : undefined;
  if (identity.name.includes('.sfdc_cms__styles/') && !style)
    throw new Error('Unsupported Digital Experience stylesheet');
  const files = (await readdir(identity.directory)).sort();
  const expected = ['_meta.json', 'content.json', ...(style ? [style.fileName] : [])].sort();
  if (JSON.stringify(files) !== JSON.stringify(expected))
    throw new Error('Digital Experience content resources changed or include unsupported variants');
  if (style) {
    const content = await readRegularFile(path.join(identity.directory, style.fileName));
    if (Buffer.byteLength(content, 'utf8') !== style.size)
      throw new Error('Digital Experience CSS payload size does not match its metadata');
    snapshot.stylesheet = { fileName: style.fileName, content };
  }
  return snapshot;
}

async function readRegularFile(file: string): Promise<string> {
  if (!(await lstat(file)).isFile()) throw new Error('Native Digital Experience validation requires regular files');
  return readFile(file, 'utf8');
}
