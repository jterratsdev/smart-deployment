import { readdir, realpath, stat } from 'node:fs/promises';
import * as path from 'node:path';
import { type MetadataComponent } from '../types/metadata.js';
import { resolveDocumentContentPath } from '../utils/document-source-files.js';
import { digitalExperienceSource } from '../utils/digital-experience-source.js';

const BUNDLE_DIRECTORIES = new Map<string, string>([
  ['LightningComponentBundle', 'lwc'],
  ['AuraDefinitionBundle', 'aura'],
  ['StaticResource', 'staticresources'],
  ['ExperienceBundle', 'experiences'],
  ['DigitalExperienceBundle', 'digitalExperiences'],
  ['GenAiPlannerBundle', 'genAiPlannerBundles'],
]);

/** Select source ownership before the CLI can recompose decomposed metadata. */
export async function selectScopedSourceFiles(
  projectRoot: string,
  packageDirectories: readonly string[],
  components: readonly MetadataComponent[]
): Promise<string[]> {
  const files = new Set<string>();
  for (const component of components) {
    const source = path.resolve(projectRoot, component.filePath);
    await validateSourcePath(projectRoot, source);
    if (!packageDirectories.some((directory) => isWithin(path.resolve(projectRoot, directory), source))) {
      throw new Error(`Selected source is outside configured package directories: ${component.type}:${component.name}`);
    }
    const selected = await componentFiles(projectRoot, source, component);
    for (const file of selected) files.add(path.relative(projectRoot, file));
  }
  return [...files].sort();
}

/** Check both lexical and resolved boundaries, including symlinked ancestors. */
export async function validateSourcePath(projectRoot: string, source: string): Promise<void> {
  if (!isWithin(path.resolve(projectRoot), path.resolve(source))) {
    throw new Error('Selected source must stay inside the Salesforce project');
  }
  let resolved: string;
  try {
    resolved = await realpath(source);
  } catch {
    throw new Error(`Selected source does not exist: ${path.relative(projectRoot, source)}`);
  }
  const resolvedRoot = await realpath(projectRoot);
  if (!isWithin(resolvedRoot, resolved)) {
    throw new Error('Selected source resolves outside the Salesforce project');
  }
  if (resolved !== path.resolve(resolvedRoot, path.relative(path.resolve(projectRoot), path.resolve(source)))) {
    throw new Error('Selected source must not traverse symbolic links');
  }
}

async function componentFiles(projectRoot: string, source: string, component: MetadataComponent): Promise<string[]> {
  const info = await stat(source);
  if (isDigitalExperienceDescriptor(component, info.isFile()))
    return selectDigitalExperienceFiles(projectRoot, source, component);
  if (component.type === 'Document') {
    if (!info.isFile()) throw new Error('Document requires a concrete descriptor file');
    const content = await resolveDocumentContentPath(source);
    await validateSourcePath(projectRoot, content);
    return [source, content];
  }
  if (component.type === 'ExperienceBundle' && source.endsWith('.site-meta.xml')) {
    return [source, ...(await collectBundleFiles(projectRoot, source.slice(0, -'.site-meta.xml'.length)))];
  }
  if (component.type === 'ObjectTranslation' && path.basename(path.dirname(source)) === component.name) {
    return collectBundleFiles(projectRoot, path.dirname(source));
  }
  if (component.type === 'StaticResource' && source.endsWith('.resource-meta.xml')) {
    const directory = source.slice(0, -'.resource-meta.xml'.length);
    try {
      if ((await stat(directory)).isDirectory()) return [source, ...(await collectBundleFiles(projectRoot, directory))];
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  const bundleDirectory = BUNDLE_DIRECTORIES.get(component.type);
  if (bundleDirectory) {
    const bundle = findBundleRoot(source, bundleDirectory, component.name);
    if (bundle) {
      const files = await collectBundleFiles(projectRoot, bundle);
      await addCompanion(
        projectRoot,
        bundle,
        component.type === 'StaticResource' ? '.resource-meta.xml' : '-meta.xml',
        files
      );
      return files;
    }
    if (component.type !== 'StaticResource') {
      throw new Error(`Cannot identify selected bundle source: ${component.type}:${component.name}`);
    }
  }
  if (!info.isFile()) {
    throw new Error(`Selected component requires a concrete source file: ${component.type}:${component.name}`);
  }
  const files = [source];
  if (source.endsWith('-meta.xml')) {
    await addCompanion(projectRoot, source.slice(0, -'-meta.xml'.length), '', files);
  } else {
    await addCompanion(projectRoot, source, '-meta.xml', files);
  }
  return files;
}

function isDigitalExperienceDescriptor(component: MetadataComponent, isFile: boolean): boolean {
  return component.type === 'DigitalExperience' || (component.type === 'DigitalExperienceBundle' && isFile);
}

async function selectDigitalExperienceFiles(
  projectRoot: string,
  source: string,
  component: MetadataComponent
): Promise<string[]> {
  const identity = digitalExperienceSource(source);
  if (!identity || identity.type !== component.type || identity.name !== component.name)
    throw new Error('Digital Experience source does not match its component identity');
  return component.type === 'DigitalExperienceBundle' ? [source] : collectBundleFiles(projectRoot, identity.directory);
}

function findBundleRoot(source: string, directory: string, name: string): string | undefined {
  let current = source;
  while (current !== path.dirname(current)) {
    if (path.basename(path.dirname(current)) === directory && path.basename(current) === name) return current;
    current = path.dirname(current);
  }
  return undefined;
}

async function collectBundleFiles(
  projectRoot: string,
  directory: string,
  visited = new Set<string>()
): Promise<string[]> {
  await validateSourcePath(projectRoot, directory);
  const resolved = await realpath(directory);
  if (visited.has(resolved)) throw new Error('Selected bundle contains a filesystem cycle');
  visited.add(resolved);
  const files: string[] = [];
  for (const entry of await readdir(directory)) {
    const file = path.join(directory, entry);
    await validateSourcePath(projectRoot, file);
    if ((await stat(file)).isDirectory()) files.push(...(await collectBundleFiles(projectRoot, file, visited)));
    else files.push(file);
  }
  return files;
}

async function addCompanion(projectRoot: string, source: string, suffix: string, files: string[]): Promise<void> {
  const companion = source + suffix;
  try {
    await stat(companion);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw error;
  }
  await validateSourcePath(projectRoot, companion);
  if ((await stat(companion)).isFile()) files.push(companion);
}

function isWithin(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}
