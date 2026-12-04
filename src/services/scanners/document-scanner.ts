import { readFile, lstat } from 'node:fs/promises';
import * as path from 'node:path';
import { parseDocument, parseDocumentFolder } from '../../parsers/document-parser.js';
import type { MetadataComponent } from '../../types/metadata.js';
import { resolveDocumentContentPath } from '../../utils/document-source-files.js';
import { folderMetadataName } from './folder-metadata-name.js';
import { buildScannerError, findFiles, scanMetadataFiles } from './scanner-runtime.js';

const SUFFIX = '.document-meta.xml';

export async function scanDocuments(
  packagePath: string,
  errors: string[],
  shouldIgnore: (file: string) => boolean
): Promise<MetadataComponent[]> {
  const folders = await scanMetadataFiles(
    packagePath,
    '**/documents/**/*.documentFolder-meta.xml',
    errors,
    'DocumentFolder',
    shouldIgnore,
    async (filePath) => {
      const name = folderMetadataName(packagePath, filePath, 'documents', '.documentFolder-meta.xml');
      if (name.includes('/')) throw new Error('Nested DocumentFolder inventory is not supported');
      return component('DocumentFolder', name, filePath, parseDocumentFolder(name, await readFile(filePath, 'utf8')));
    }
  );
  const candidates = await documentCandidates(packagePath);
  const documents = await Promise.all(
    [...candidates].map(async ([filePath, members]) => {
      if (members.every(shouldIgnore)) return undefined;
      try {
        return await parseDocumentComponent(packagePath, filePath, shouldIgnore);
      } catch (error) {
        errors.push(buildScannerError('Document', filePath, error));
        return undefined;
      }
    })
  );
  return [...folders, ...documents.filter((entry): entry is MetadataComponent => entry !== undefined)];
}

async function documentCandidates(packagePath: string): Promise<Map<string, string[]>> {
  const matches = await findFiles(packagePath, '**/documents/**/*');
  const entries = await Promise.all(matches.map(async (file) => ({ file, isFile: (await lstat(file)).isFile() })));
  const candidates = new Map<string, string[]>();
  for (const { file, isFile } of entries) {
    if (!isFile || file.endsWith('.documentFolder-meta.xml')) continue;
    const descriptor = file.endsWith(SUFFIX) ? file : path.join(path.dirname(file), path.parse(file).name + SUFFIX);
    const group = candidates.get(descriptor) ?? [];
    group.push(file);
    candidates.set(descriptor, group);
  }
  return candidates;
}

async function parseDocumentComponent(
  packagePath: string,
  filePath: string,
  shouldIgnore: (file: string) => boolean
): Promise<MetadataComponent> {
  const name = folderMetadataName(packagePath, filePath, 'documents', SUFFIX);
  if (!name.includes('/')) throw new Error('Document requires a folder-qualified identity');
  const content = await resolveDocumentContentPath(filePath);
  if (shouldIgnore(filePath) || shouldIgnore(content)) throw new Error('Partially ignored Document');
  parseDocument(await readFile(filePath, 'utf8'));
  return component('Document', name, filePath, new Set([`DocumentFolder:${name.slice(0, name.lastIndexOf('/'))}`]));
}

function component(
  type: 'Document' | 'DocumentFolder',
  name: string,
  filePath: string,
  dependencies: Set<string>
): MetadataComponent {
  return { type, name, filePath, dependencies, dependents: new Set(), priorityBoost: 0 };
}
