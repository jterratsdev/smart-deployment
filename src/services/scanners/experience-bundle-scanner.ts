import * as path from 'node:path';
import {
  readExperienceSnapshot,
  experienceDigest,
  isExperienceResource,
} from '../../utils/experience-bundle-snapshot.js';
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
  shouldIgnore: (file: string) => boolean,
  networks: MetadataComponent[] = []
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
        const bundle = await parseBundle(directory, shouldIgnore);
        const matches = networks.filter(
          (n) => n.type === 'Network' && n.facts?.kind === 'network' && n.facts.picassoSite === bundle.name
        );
        if (matches.length === 1) {
          bundle.dependencies.delete('ExperienceSiteContext:' + encodeURIComponent(bundle.name));
          bundle.dependencies.add('Network:' + matches[0].name);
        }
        return bundle;
      } catch (error) {
        errors.push(buildScannerError('ExperienceBundle', directory, error));
        return undefined;
      }
    })
  );
  return components.filter((component): component is MetadataComponent => component !== undefined);
}

async function parseBundle(directory: string, shouldIgnore: (file: string) => boolean): Promise<MetadataComponent> {
  const snapshot = await readExperienceSnapshot(directory);
  const descriptor = parseExperienceDescriptor(snapshot.descriptor);
  const files = snapshot.resources.filter((f) => f.relativePath.endsWith('.json'));
  if (!files.length) throw new Error('ExperienceBundle requires JSON resources');
  if (files.some((f) => shouldIgnore(path.join(directory, f.relativePath))))
    throw new Error('ExperienceBundle contains ignored resources; partial bundles are not supported');
  const resources = files.map((f) => parseExperienceResource(f.content));
  const supported =
    descriptor.type === 'ChatterNetworkPicasso' &&
    snapshot.resources.every((f) => isExperienceResource(f.relativePath));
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
    ...(supported ? { sourceDigest: experienceDigest(snapshot) } : {}),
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
