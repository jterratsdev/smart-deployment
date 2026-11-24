import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { expect } from 'chai';
import { afterEach, beforeEach, describe, it } from 'mocha';
import { CliCommitScopeGitChangeProvider } from '../../../src/deployment/commit-scope-git-provider.js';

const execFileAsync = promisify(execFile);

describe('Commit scope Git changes', () => {
  let root: string;
  const git = async (...args: string[]): Promise<string> =>
    (
      await execFileAsync(
        'git',
        ['-c', 'user.name=Scope Test', '-c', 'user.email=scope@example.invalid', '-c', 'commit.gpgsign=false', ...args],
        { cwd: root }
      )
    ).stdout.trim();

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'sd-scope-git-'));
    await git('init', '--quiet');
    await writeFile(path.join(root, 'baseline.txt'), 'baseline');
    await git('add', '.');
    await git('commit', '-m', 'baseline');
  });

  afterEach(async () => rm(root, { recursive: true, force: true }));

  it('includes root-commit additions', async () => {
    const changes = await new CliCommitScopeGitChangeProvider().listCommitChanges(root, ['HEAD']);
    expect(changes).to.deep.equal([{ commit: 'HEAD', status: 'added', path: 'baseline.txt' }]);
  });

  it('compares a merge with its first parent and preserves unusual paths', async () => {
    const firstParent = await git('rev-parse', 'HEAD');
    const name = 'metadata space-ñ\tfile.txt';
    await writeFile(path.join(root, name), 'feature');
    await git('add', '.');
    await git('commit', '-m', 'feature');
    const feature = await git('rev-parse', 'HEAD');
    const tree = await git('rev-parse', 'HEAD^{tree}');
    const merge = await git('commit-tree', tree, '-p', firstParent, '-p', feature, '-m', 'merge');
    const changes = await new CliCommitScopeGitChangeProvider().listCommitChanges(root, [merge]);
    expect(changes).to.deep.equal([{ commit: merge, status: 'added', path: name }]);
  });

  it('keeps deletions distinct from modifications', async () => {
    await git('rm', 'baseline.txt');
    await git('commit', '-m', 'remove');
    const changes = await new CliCommitScopeGitChangeProvider().listCommitChanges(root, ['HEAD']);
    expect(changes).to.deep.equal([{ commit: 'HEAD', status: 'deleted', path: 'baseline.txt' }]);
  });

  it('rejects option-shaped revisions', async () => {
    let failure: unknown;
    try {
      await new CliCommitScopeGitChangeProvider().listCommitChanges(root, ['--all']);
    } catch (error) {
      failure = error;
    }
    expect(failure).to.be.instanceOf(Error);
  });
});
