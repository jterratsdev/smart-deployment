import { constants } from 'node:fs';
import { lstat, mkdir, open, readFile, realpath } from 'node:fs/promises';
import * as path from 'node:path';

export function projectRelativePath(root: string, candidate: string): string {
  const relative = path.relative(root, candidate);
  if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative))
    throw new Error('Lifecycle paths must remain inside the selected project.');
  return relative;
}

export async function validateProjectPath(root: string, candidate: string, createParents = false): Promise<void> {
  const segments = projectRelativePath(root, candidate).split(path.sep);
  let current = root;
  for (const [index, segment] of segments.entries()) {
    current = path.join(current, segment);
    try {
      const entry = await lstat(current);
      if (entry.isSymbolicLink() || (index < segments.length - 1 && !entry.isDirectory()))
        throw new Error('Lifecycle paths cannot contain symlinks or non-directory ancestors.');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      if (createParents && index < segments.length - 1) {
        await mkdir(current, { mode: 0o700 });
        await syncLifecycleParent(current);
      }
    }
  }
}

/** Persist a newly created directory entry before relying on any descendant state. */
export async function syncLifecycleParent(entryPath: string): Promise<void> {
  if (process.platform === 'win32') return;
  const directory = await open(path.dirname(entryPath), constants.O_RDONLY);
  try {
    await directory.sync();
  } finally {
    await directory.close();
  }
}

export async function readLifecyclePackages(root: string): Promise<string[]> {
  const projectFile = path.join(root, 'sfdx-project.json');
  await validateProjectPath(root, projectFile);
  let config: unknown;
  try {
    config = JSON.parse(await readFile(projectFile, 'utf8')) as unknown;
  } catch {
    throw new Error('Lifecycle persistence requires a readable Salesforce project configuration.');
  }
  const packages = (config as { packageDirectories?: unknown })?.packageDirectories;
  if (!Array.isArray(packages) || packages.length === 0)
    throw new Error('Lifecycle persistence requires package directories.');
  return packages.map((entry: unknown) => {
    const packagePath = (entry as { path?: unknown })?.path;
    if (typeof packagePath !== 'string' || packagePath.length === 0 || path.isAbsolute(packagePath))
      throw new Error('Invalid lifecycle package directory.');
    const absolute = path.resolve(root, packagePath);
    projectRelativePath(root, absolute);
    return absolute;
  });
}

export async function resolveLifecycleFile(root: string, input: string): Promise<string> {
  if ((await realpath(root)) !== root) throw new Error('Lifecycle project root must be canonical.');
  const candidate = path.resolve(root, input);
  projectRelativePath(root, candidate);
  for (const packagePath of await readLifecyclePackages(root)) {
    const relative = path.relative(packagePath, candidate);
    if (!relative || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative)))
      throw new Error('Lifecycle state must be outside package directories.');
  }
  if (['sfdx-project.json', '.forceignore', '.smart-deployment.json'].includes(path.relative(root, candidate)))
    throw new Error('Lifecycle state cannot replace project configuration.');
  await validateProjectPath(root, candidate, true);
  return candidate;
}
