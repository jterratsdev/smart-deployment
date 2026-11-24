import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { CommitScopeGitChange, CommitScopeGitChangeProvider } from './commit-scope-service.js';

const execFileAsync = promisify(execFile);

/** A merge contributes the tree difference against its first parent. */
export class CliCommitScopeGitChangeProvider implements CommitScopeGitChangeProvider {
  public async listCommitChanges(projectRoot: string, commits: string[]): Promise<CommitScopeGitChange[]> {
    const changes = await Promise.all(commits.map((commit) => this.readCommit(projectRoot, commit)));
    const unique = new Map(changes.flat().map((change) => [`${change.commit}:${change.path}`, change]));
    return [...unique.values()].sort(
      (left, right) => left.commit.localeCompare(right.commit) || left.path.localeCompare(right.path)
    );
  }

  private async readCommit(projectRoot: string, commit: string): Promise<CommitScopeGitChange[]> {
    const runGit = async (args: string[]): Promise<string> =>
      (await execFileAsync('git', args, { cwd: projectRoot })).stdout;
    const sha = (await runGit(['rev-parse', '--verify', '--end-of-options', `${commit}^{commit}`])).trim();
    const [, parent] = (await runGit(['rev-list', '--parents', '-n', '1', sha])).trim().split(' ');
    const args = parent
      ? ['diff', '--name-status', '--no-renames', '-z', parent, sha, '--']
      : ['diff-tree', '--no-commit-id', '--name-status', '--no-renames', '-r', '--root', '-z', sha, '--'];
    return parseNameStatus(await runGit(args), commit);
  }
}

function parseNameStatus(output: string, commit: string): CommitScopeGitChange[] {
  const fields = output.split('\0');
  const changes: CommitScopeGitChange[] = [];
  for (let index = 0; index + 1 < fields.length; index += 2) {
    const [status, filePath] = fields.slice(index, index + 2);
    changes.push({
      commit,
      status: status === 'D' ? 'deleted' : status === 'A' ? 'added' : 'changed',
      path: filePath,
    });
  }
  return changes;
}
