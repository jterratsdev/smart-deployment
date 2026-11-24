import { appendFile, copyFile, link, lstat, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import * as path from 'node:path';
import { expect } from 'chai';
import { afterEach, describe, it } from 'mocha';
import { LifecycleStateStore } from '../../../src/deployment/lifecycle-state-store.js';
import { buildLifecycleContext } from '../../../src/deployment/lifecycle-plan-fingerprint.js';
import type { LifecycleContext } from '../../../src/deployment/lifecycle-state-types.js';
import { lifecycleFixture, lifecycleOrgId, rejection } from './lifecycle-test-fixture.js';

describe('LifecycleStateStore', () => {
  const roots: string[] = [];
  const store = new LifecycleStateStore();
  async function fixture(): Promise<{ context: LifecycleContext; filePath: string; resume: boolean }> {
    const plan = await lifecycleFixture();
    roots.push(plan.projectRoot);
    return {
      context: await buildLifecycleContext(plan, lifecycleOrgId),
      filePath: '.smart-deployment/ci-publish/lifecycle.jsonl',
      resume: false,
    };
  }
  afterEach(async () => {
    await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  });

  it('durably restores successful version receipts and known failed retries', async () => {
    const options = await fixture();
    const first = await store.open(options);
    await first.started('0:0');
    await first.succeeded('0:0', '12');
    await first.started('1:0');
    await first.failed('1:0');
    await first.close();
    const resumed = await store.open({ ...options, resume: true });
    expect(resumed.receipts.get('0:0')).to.deep.equal({ key: '0:0', status: 'succeeded', publishedVersion: '12' });
    await resumed.started('1:0');
    await resumed.succeeded('1:0');
    await resumed.close();
    const text = await readFile(path.join(options.context.projectRoot, options.filePath), 'utf8');
    expect(text.trim().split('\n')).to.have.length(7);
    expect(text).not.to.include('stdout');
    if (process.platform !== 'win32')
      expect((await lstat(path.join(options.context.projectRoot, options.filePath))).mode & 0o777).to.equal(0o600);
  });

  it('keeps an interrupted started receipt and prohibits replay through the store', async () => {
    const options = await fixture();
    const first = await store.open(options);
    await first.started('0:0');
    await first.close();
    const resumed = await store.open({ ...options, resume: true });
    expect(resumed.receipts.get('0:0')?.status).to.equal('started');
    expect(await rejection(() => resumed.started('0:0'))).to.include('transition');
    await resumed.close();
  });

  it('never overwrites existing state on a fresh execution and releases failed-open locks', async () => {
    const options = await fixture();
    const session = await store.open(options);
    await session.close();
    const file = path.join(options.context.projectRoot, options.filePath);
    const original = await readFile(file, 'utf8');
    expect(await rejection(() => store.open(options))).to.include('already exists');
    expect(await readFile(file, 'utf8')).to.equal(original);
    const resumed = await store.open({ ...options, resume: true });
    await resumed.close();
  });

  it('holds exclusive ownership and never steals a stale lock', async () => {
    const options = await fixture();
    const first = await store.open(options);
    expect(await rejection(() => store.open({ ...options, resume: true }))).to.include('locked');
    await first.close();
    await writeFile(path.join(options.context.projectRoot, options.filePath) + '.lock', 'stale');
    expect(await rejection(() => store.open({ ...options, resume: true }))).to.include('locked');
  });

  it('rejects changed org and fingerprint contexts', async () => {
    const options = await fixture();
    const first = await store.open(options);
    await first.close();
    for (const context of [
      { ...options.context, orgId: '00D000000000002AAA' },
      { ...options.context, planFingerprint: 'b'.repeat(64) },
    ])
      expect(await rejection(() => store.open({ ...options, context, resume: true }))).to.include('does not match');
  });

  it('rejects partial, malformed, unknown-schema and impossible receipt journals', async () => {
    const options = await fixture();
    const first = await store.open(options);
    await first.close();
    const file = path.join(options.context.projectRoot, options.filePath);
    const header = await readFile(file, 'utf8');
    for (const invalid of [
      header + '{',
      header + 'broken\n',
      header.replace('1.0', '2.0'),
      header + '{"key":"0:0","status":"succeeded"}\n',
      header + '{"key":"0:0","status":"invented"}\n',
    ]) {
      await writeFile(file, invalid);
      expect(await rejection(() => store.open({ ...options, resume: true }))).to.match(/journal|schema|receipt/);
    }
  });

  it('rejects extra fields and invalid versions without writing a receipt', async () => {
    const options = await fixture();
    const session = await store.open(options);
    await session.started('0:0');
    expect(await rejection(() => session.succeeded('0:0', '--other'))).to.include('receipt');
    await session.close();
    const file = path.join(options.context.projectRoot, options.filePath);
    await appendFile(file, '{"key":"0:0","status":"succeeded","stdout":"secret"}\n');
    expect(await rejection(() => store.open({ ...options, resume: true }))).to.include('receipt');
  });

  it('rejects state outside project, inside source, or replacing project configuration', async () => {
    const options = await fixture();
    for (const filePath of ['../outside.jsonl', 'force-app/state.jsonl', 'sfdx-project.json'])
      expect(await rejection(() => store.open({ ...options, filePath }))).to.match(/project|package|configuration/);
  });

  it('rejects symlinked state files and state ancestors', async () => {
    const options = await fixture();
    const first = await store.open(options);
    await first.close();
    const file = path.join(options.context.projectRoot, options.filePath);
    const target = path.join(options.context.projectRoot, 'target.jsonl');
    await writeFile(target, await readFile(file));
    await rm(file);
    await symlink(target, file);
    expect(await rejection(() => store.open({ ...options, resume: true }))).to.include('symlink');
    await symlink(path.dirname(file), path.join(options.context.projectRoot, 'linked'));
    expect(await rejection(() => store.open({ ...options, filePath: 'linked/other.jsonl' }))).to.include('symlink');
  });

  it('keeps caller snapshots isolated and rejects writes after close', async () => {
    const options = await fixture();
    const session = await store.open(options);
    const snapshot = session.receipts;
    await session.started('0:0');
    expect(snapshot.size).to.equal(0);
    await session.close();
    await session.close();
    expect(await rejection(() => session.failed('0:0'))).to.include('not writable');
  });

  it('rejects state copied from another project even with the same source fingerprint', async () => {
    const firstOptions = await fixture();
    const first = await store.open(firstOptions);
    await first.close();
    const secondOptions = await fixture();
    const second = await store.open(secondOptions);
    await second.close();
    await copyFile(
      path.join(firstOptions.context.projectRoot, firstOptions.filePath),
      path.join(secondOptions.context.projectRoot, secondOptions.filePath)
    );
    expect(await rejection(() => store.open({ ...secondOptions, resume: true }))).to.include('does not match');
  });

  it('rejects hard-linked journals and malformed contexts', async () => {
    const options = await fixture();
    const session = await store.open(options);
    await session.close();
    await link(
      path.join(options.context.projectRoot, options.filePath),
      path.join(options.context.projectRoot, 'copy.jsonl')
    );
    expect(await rejection(() => store.open({ ...options, resume: true }))).to.include('hard links');
    expect(
      await rejection(() => store.open({ ...options, context: { ...options.context, orgId: 'alias' } }))
    ).to.include('Invalid lifecycle context');
  });

  it('rejects removed locks on close without exposing filesystem paths', async () => {
    const options = await fixture();
    const session = await store.open(options);
    await rm(path.join(options.context.projectRoot, options.filePath) + '.lock');
    const message = await rejection(() => session.close());
    expect(message).to.include('could not be closed safely');
    expect(message).not.to.include(options.context.projectRoot);
  });
});
