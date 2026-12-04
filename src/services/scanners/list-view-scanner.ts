import { readFile } from 'node:fs/promises';
import * as path from 'node:path';
import { parseListView } from '../../parsers/list-view-parser.js';
import type { MetadataComponent } from '../../types/metadata.js';
import { scanMetadataFiles } from './scanner-runtime.js';

export async function scanListViews(
  packagePath: string,
  errors: string[],
  shouldIgnore: (filePath: string) => boolean
): Promise<MetadataComponent[]> {
  return scanMetadataFiles(
    packagePath,
    '**/objects/*/listViews/*.listView-meta.xml',
    errors,
    'ListView',
    shouldIgnore,
    async (filePath): Promise<MetadataComponent> => {
      const owner = path.basename(path.dirname(path.dirname(filePath)));
      const name = `${owner}.${path.basename(filePath, '.listView-meta.xml')}`;
      const dependencies = parseListView(name, await readFile(filePath, 'utf8'));
      return {
        type: 'ListView',
        name,
        filePath,
        dependencies,
        dependencyDetails: [...dependencies].map((nodeId) => ({ nodeId, kind: 'hard', source: 'parser' })),
        dependents: new Set(),
        priorityBoost: 0,
      };
    }
  );
}
