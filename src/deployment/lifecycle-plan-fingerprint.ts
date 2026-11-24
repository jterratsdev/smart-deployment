import { createHash, type Hash } from 'node:crypto';
import { lstat, readFile, readdir, realpath } from 'node:fs/promises';
import * as path from 'node:path';
import type { SpecialDeploymentPlan } from './special-deployment-plan.js';
import type { LifecycleContext } from './lifecycle-state-types.js';
import { validateLifecycleContext } from './lifecycle-state-validation.js';
import { projectRelativePath, readLifecyclePackages, validateProjectPath } from './lifecycle-paths.js';

export async function buildLifecycleContext(plan: SpecialDeploymentPlan, orgId: string): Promise<LifecycleContext> {
  try {
    return await computeLifecycleContext(plan, orgId);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code) throw new Error('Lifecycle source files could not be read safely.');
    throw error;
  }
}

async function computeLifecycleContext(plan: SpecialDeploymentPlan, orgId: string): Promise<LifecycleContext> {
  const projectRoot = await realpath(plan.projectRoot);
  const hash = createHash('sha256');
  hash.update(
    JSON.stringify({
      apiVersion: plan.apiVersion,
      autoActivate: plan.autoActivate,
      since: plan.since ?? null,
      phases: plan.phases.map((phase) => ({
        kind: phase.kind,
        components: [...phase.components].sort(),
        excludedTypes: [...(phase.excludedTypes ?? [])].sort(),
        changedPaths: [...(phase.changedPaths ?? [])].sort(),
        skipped: phase.skipped,
        commands: phase.commands.map((command) => ({
          tool: command.tool,
          args: normalizeTargetArgs(command.args, orgId),
        })),
      })),
    })
  );
  for (const name of ['sfdx-project.json', '.forceignore', '.smart-deployment.json'])
    await hashOptionalFile(hash, projectRoot, path.join(projectRoot, name));
  const packages = [...new Set(await readLifecyclePackages(projectRoot))].sort();
  for (const directory of packages) await hashDirectory(hash, projectRoot, directory);
  const context = { projectRoot, orgId, planFingerprint: hash.digest('hex') };
  validateLifecycleContext(context);
  return context;
}

function normalizeTargetArgs(args: string[], orgId: string): string[] {
  return args.map((arg, index) => {
    if (index > 0 && ['-o', '--target-org'].includes(args[index - 1])) return orgId;
    if (/^(?:-o|--target-org)=/.test(arg)) return `${arg.slice(0, arg.indexOf('='))}=${orgId}`;
    return arg;
  });
}

async function hashOptionalFile(hash: Hash, root: string, file: string): Promise<void> {
  await validateProjectPath(root, file);
  try {
    await hashFile(hash, root, file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    hash.update(JSON.stringify([projectRelativePath(root, file), null]));
  }
}

async function hashFile(hash: Hash, root: string, file: string): Promise<void> {
  const stats = await lstat(file);
  if (!stats.isFile() || stats.isSymbolicLink())
    throw new Error('Lifecycle source must contain regular files without symlinks.');
  const content = await readFile(file);
  const name = projectRelativePath(root, file).split(path.sep).join('/');
  hash.update(JSON.stringify([name, content.length]));
  hash.update(content);
}

async function hashDirectory(hash: Hash, root: string, directory: string): Promise<void> {
  await validateProjectPath(root, directory);
  if (!(await lstat(directory)).isDirectory()) throw new Error('Lifecycle package directory does not exist.');
  const entries = (await readdir(directory, { withFileTypes: true })).sort((left, right) =>
    left.name.localeCompare(right.name)
  );
  hash.update(JSON.stringify([projectRelativePath(root, directory).split(path.sep).join('/'), 'directory']));
  for (const entry of entries) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) await hashDirectory(hash, root, file);
    else await hashFile(hash, root, file);
  }
}
