import { readFile } from 'node:fs/promises';
import * as path from 'node:path';
import { parseUiDefinition, type UiDefinitionType } from '../../parsers/ui-definition-parser.js';
import type { MetadataComponent, MetadataType } from '../../types/metadata.js';
import { scanMetadataFiles } from './scanner-runtime.js';

type UiScanner = {
  type: UiDefinitionType;
  canonicalType: MetadataType;
  pattern: string;
  suffix: string;
  objectScoped?: boolean;
};
const SCANNERS: UiScanner[] = [
  {
    type: 'QuickAction',
    canonicalType: 'QuickAction',
    pattern: '**/quickActions/*.quickAction-meta.xml',
    suffix: '.quickAction-meta.xml',
  },
  {
    type: 'CustomApplication',
    canonicalType: 'LightningApp',
    pattern: '**/applications/*.app-meta.xml',
    suffix: '.app-meta.xml',
  },
  { type: 'CustomTab', canonicalType: 'CustomTab', pattern: '**/tabs/*.tab-meta.xml', suffix: '.tab-meta.xml' },
  {
    type: 'WebLink',
    canonicalType: 'WebLink',
    pattern: '**/objects/*/webLinks/*.webLink-meta.xml',
    suffix: '.webLink-meta.xml',
    objectScoped: true,
  },
  {
    type: 'RecordType',
    canonicalType: 'RecordType',
    pattern: '**/objects/*/recordTypes/*.recordType-meta.xml',
    suffix: '.recordType-meta.xml',
    objectScoped: true,
  },
];

export async function scanUiDefinitions(
  packagePath: string,
  errors: string[],
  shouldIgnore: (filePath: string) => boolean
): Promise<MetadataComponent[]> {
  const groups = await Promise.all(
    SCANNERS.map((scanner) =>
      scanMetadataFiles(
        packagePath,
        scanner.pattern,
        errors,
        scanner.type,
        shouldIgnore,
        async (filePath): Promise<MetadataComponent> => {
          const member = path.basename(filePath, scanner.suffix);
          const name = scanner.objectScoped
            ? `${path.basename(path.dirname(path.dirname(filePath)))}.${member}`
            : member;
          return {
            type: scanner.canonicalType,
            name,
            filePath,
            dependencies: parseUiDefinition(scanner.type, name, await readFile(filePath, 'utf8')),
            dependents: new Set(),
            priorityBoost: 0,
          };
        }
      )
    )
  );
  return groups.flat();
}
