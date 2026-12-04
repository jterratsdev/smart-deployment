import { readFile, stat } from 'node:fs/promises';
import * as path from 'node:path';
import { parseContentAsset } from '../../parsers/content-asset-parser.js';
import type { MetadataComponent } from '../../types/metadata.js';
import { buildScannerError, findFiles } from './scanner-runtime.js';

export async function scanContentAssets(
  packagePath: string,
  errors: string[],
  shouldIgnore: (file: string) => boolean
): Promise<MetadataComponent[]> {
  const files = await findFiles(packagePath, '**/contentassets/*.asset{,-meta.xml}');
  const candidates = new Set(files.map((file) => file.replace(/-meta\.xml$/, '')));
  const components = await Promise.all(
    [...candidates].map(async (filePath) => {
      const descriptor = `${filePath}-meta.xml`;
      if (shouldIgnore(filePath) && shouldIgnore(descriptor)) return undefined;
      try {
        if (shouldIgnore(filePath) || shouldIgnore(descriptor)) throw new Error('Partially ignored ContentAsset');
        if (!(await stat(filePath)).isFile() || !(await stat(descriptor)).isFile())
          throw new Error('ContentAsset requires both content and descriptor files');
        const dependencies = parseContentAsset(await readFile(descriptor, 'utf8'));
        return {
          type: 'ContentAsset' as const,
          name: path.basename(filePath, '.asset'),
          filePath,
          dependencies,
          dependents: new Set<string>(),
          priorityBoost: 0,
        };
      } catch (error) {
        errors.push(buildScannerError('ContentAsset', filePath, error));
        return undefined;
      }
    })
  );
  return components.filter((component): component is NonNullable<typeof component> => component !== undefined);
}
