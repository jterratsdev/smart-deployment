import { readFile } from 'node:fs/promises';
import * as path from 'node:path';
import { parsePolicyMetadata, type PolicyMetadataType } from '../../parsers/policy-metadata-parser.js';
import type { MetadataComponent } from '../../types/metadata.js';
import { scanMetadataFiles } from './scanner-runtime.js';

const SCANNERS: Array<{ type: PolicyMetadataType; pattern: string; suffix: string; objectScoped: boolean }> = [
  { type: 'Role', pattern: '**/roles/*.role-meta.xml', suffix: '.role-meta.xml', objectScoped: false },
  { type: 'Group', pattern: '**/groups/*.group-meta.xml', suffix: '.group-meta.xml', objectScoped: false },
  {
    type: 'PermissionSetGroup',
    pattern: '**/permissionsetgroups/*.permissionsetgroup-meta.xml',
    suffix: '.permissionsetgroup-meta.xml',
    objectScoped: false,
  },
  {
    type: 'TopicsForObjects',
    pattern: '**/topicsForObjects/*.topicsForObjects-meta.xml',
    suffix: '.topicsForObjects-meta.xml',
    objectScoped: false,
  },
  {
    type: 'ValidationRule',
    pattern: '**/objects/*/validationRules/*.validationRule-meta.xml',
    suffix: '.validationRule-meta.xml',
    objectScoped: true,
  },
];

export async function scanPolicyMetadata(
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
          const dependencies = parsePolicyMetadata(scanner.type, name, await readFile(filePath, 'utf8'));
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
