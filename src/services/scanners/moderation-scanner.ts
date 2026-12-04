import { readFile } from 'node:fs/promises';
import * as path from 'node:path';
import { parseModerationMetadata, type ModerationMetadataType } from '../../parsers/moderation-parser.js';
import type { MetadataComponent } from '../../types/metadata.js';
import { scanMetadataFiles } from './scanner-runtime.js';

const SCANNERS: Array<{ type: ModerationMetadataType; directory: string; suffix: string }> = [
  { type: 'KeywordList', directory: 'moderation', suffix: '.keywords-meta.xml' },
  { type: 'ModerationRule', directory: 'moderation', suffix: '.rule-meta.xml' },
  { type: 'UserCriteria', directory: 'userCriteria', suffix: '.userCriteria-meta.xml' },
];

export async function scanModerationMetadata(
  packagePath: string,
  errors: string[],
  shouldIgnore: (filePath: string) => boolean
): Promise<MetadataComponent[]> {
  const groups = await Promise.all(
    SCANNERS.map((scanner) =>
      scanMetadataFiles(
        packagePath,
        `**/${scanner.directory}/*${scanner.suffix}`,
        errors,
        scanner.type,
        shouldIgnore,
        async (filePath): Promise<MetadataComponent> => {
          const name = path.basename(filePath, scanner.suffix);
          const dependencies = parseModerationMetadata(scanner.type, name, await readFile(filePath, 'utf8'));
          return {
            type: scanner.type,
            name,
            filePath,
            dependencies,
            dependencyDetails: [...dependencies].map((nodeId) => ({ nodeId, kind: 'hard', source: 'parser' })),
            dependents: new Set(),
            priorityBoost: 0,
          };
        }
      )
    )
  );
  return groups.flat();
}
