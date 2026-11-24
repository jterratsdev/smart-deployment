import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { glob } from 'glob';

const execFileAsync = promisify(execFile);

export async function getChangedPaths(projectRoot: string, since?: string): Promise<string[]> {
  if (!since) {
    const files = await glob('**/*', {
      cwd: projectRoot,
      nodir: true,
      ignore: ['**/node_modules/**', '**/.git/**', '**/lib/**'],
    });
    return files.sort();
  }

  const { stdout } = await execFileAsync('git', ['diff', '--name-only', since, 'HEAD', '--'], { cwd: projectRoot });
  return stdout
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter(Boolean)
    .sort();
}
