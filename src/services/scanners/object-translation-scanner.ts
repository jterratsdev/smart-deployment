import { readFile } from 'node:fs/promises';
import * as path from 'node:path';
import { parseFieldTranslation, parseObjectTranslation } from '../../parsers/object-translation-parser.js';
import type { MetadataComponent } from '../../types/metadata.js';
import { findFiles, scanMetadataFiles } from './scanner-runtime.js';

export async function scanObjectTranslations(
  packagePath: string,
  errors: string[],
  shouldIgnore: (filePath: string) => boolean
): Promise<MetadataComponent[]> {
  return scanMetadataFiles(
    packagePath,
    '**/objectTranslations/**/*.objectTranslation-meta.xml',
    errors,
    'ObjectTranslation',
    shouldIgnore,
    async (filePath) => {
      const name = path.basename(filePath, '.objectTranslation-meta.xml');
      const dependencies = parseObjectTranslation(name, await readFile(filePath, 'utf8'));
      if (path.basename(path.dirname(filePath)) === name) {
        const children = await findFiles(path.dirname(filePath), '*.fieldTranslation-meta.xml');
        const references = await Promise.all(
          children
            .filter((child) => !shouldIgnore(child))
            .map(async (child) => parseFieldTranslation(name, await readFile(child, 'utf8')))
        );
        for (const reference of references) dependencies.add(reference);
      }
      return { type: 'ObjectTranslation', name, filePath, dependencies, dependents: new Set(), priorityBoost: 0 };
    }
  );
}
