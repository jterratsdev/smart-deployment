import { readFile } from 'node:fs/promises';
import * as path from 'node:path';
import {
  parseExperienceDescriptor,
  parseExperienceResource,
  type ExperienceResourceFacts,
} from '../../parsers/experience-resource-parser.js';
import type { MetadataComponent } from '../../types/metadata.js';
import { buildScannerError, findDirectories, findFiles } from './scanner-runtime.js';

const SUFFIX = '.site-meta.xml';

export async function scanExperienceBundles(
  packagePath: string,
  errors: string[],
  shouldIgnore: (file: string) => boolean
): Promise<MetadataComponent[]> {
  const [descriptors, directories] = await Promise.all([
    findFiles(packagePath, '**/experiences/*.site-meta.xml'),
    findDirectories(packagePath, '**/experiences/*'),
  ]);
  const candidates = new Set([...directories, ...descriptors.map((file) => file.slice(0, -SUFFIX.length))]);
  const components = await Promise.all(
    [...candidates].map(async (directory) => {
      if (shouldIgnore(directory) || shouldIgnore(directory + SUFFIX)) return undefined;
      try {
        return await parseBundle(directory, shouldIgnore);
      } catch (error) {
        errors.push(buildScannerError('ExperienceBundle', directory, error));
        return undefined;
      }
    })
  );
  return components.filter((component): component is MetadataComponent => component !== undefined);
}

async function parseBundle(directory: string, shouldIgnore: (file: string) => boolean): Promise<MetadataComponent> {
  parseExperienceDescriptor(await readFile(directory + SUFFIX, 'utf8'));
  const files = await findFiles(directory, '**/*.json');
  if (!files.length) throw new Error('ExperienceBundle requires JSON resources');
  if (files.some(shouldIgnore))
    throw new Error('ExperienceBundle contains ignored resources; partial bundles are not supported');
  const resources = await Promise.all(files.map(async (file) => parseExperienceResource(await readFile(file, 'utf8'))));
  validateLinks(resources);
  const name = path.basename(directory);
  // Inventory alone does not verify the site's network, template or component-specific configuration.
  const dependencies = new Set([
    `ExperienceSiteContext:${encodeURIComponent(name)}`,
    `ExperienceConfiguration:${encodeURIComponent(name)}`,
    ...resources.flatMap((resource) =>
      resource.components.map((component) => `ExperienceComponent:${encodeURIComponent(component.name)}`)
    ),
  ]);
  return {
    type: 'ExperienceBundle',
    name,
    filePath: directory + SUFFIX,
    dependencies,
    dependents: new Set(),
    priorityBoost: 0,
  };
}

function validateLinks(resources: ExperienceResourceFacts[]): void {
  const identities = new Set<string>();
  for (const identity of resources.flatMap((resource) => resource.identities)) {
    if (identities.has(identity.id)) throw new Error('ExperienceBundle contains duplicate resource identities');
    identities.add(identity.id);
  }
  for (const link of resources.flatMap((resource) => resource.links)) {
    if (!identities.has(link.target)) throw new Error(`ExperienceBundle ${link.field} references a missing resource`);
  }
}
