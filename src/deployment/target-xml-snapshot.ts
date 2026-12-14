import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { ReferenceTargetContext } from '../types/reference-resolution.js';
import { connectTargetReferences } from './target-reference-connection.js';

export type XmlMember = { type: string; name: string; relativePath: string };
export type TargetXmlSnapshot = { target: ReferenceTargetContext; retrieveId: string; digests: Map<string, string> };
type RetrieveFile = { type: string; fullName: string; filePath: string; state: string };
type RetrieveResult = {
  status: number;
  result?: { done: boolean; success: boolean; status: string; id: string; files: RetrieveFile[]; messages?: string[] };
};
type Execute = (args: string[], cwd: string) => Promise<string>;
const run = promisify(execFile);
const execute: Execute = async (args, cwd) => (await run('sf', args, { cwd, maxBuffer: 16 * 1024 * 1024 })).stdout;

export async function fileDigest(root: string, file: string): Promise<string> {
  const actual = await realpath(file);
  if (!actual.startsWith((await realpath(root)) + path.sep) || !(await lstat(file)).isFile())
    throw new Error('Comparison source must be a regular file within its project.');
  return createHash('sha256')
    .update(await readFile(actual))
    .digest('hex');
}

async function readDigests(
  files: RetrieveFile[],
  members: readonly XmlMember[],
  root: string
): Promise<Map<string, string>> {
  const digests = new Map<string, string>();
  await Promise.all(
    members.map(async (member) => {
      const matches = files.filter((f) => f.type === member.type && f.fullName === member.name);
      if (matches.length !== 1 || matches[0].state !== 'Created') return;
      const expected = path.join(root, member.relativePath);
      if (path.resolve(matches[0].filePath) !== expected) return;
      digests.set(member.type + ':' + member.name, await fileDigest(root, expected));
    })
  );
  return digests;
}

export async function retrieveXmlSnapshot(
  members: readonly XmlMember[],
  targetOrg: string,
  apiVersion: string,
  command: Execute = execute,
  connect: (
    org: string,
    version: string
  ) => Promise<Pick<Awaited<ReturnType<typeof connectTargetReferences>>, 'identity'>> = connectTargetReferences
): Promise<TargetXmlSnapshot> {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'sd-compare-')));
  try {
    const target = { ...(await (await connect(targetOrg, apiVersion)).identity()), apiVersion };
    if (!target.orgId || !target.principal) throw new Error('Missing comparison identity.');
    const source = path.join(root, 'force-app');
    await mkdir(source);
    await writeFile(
      path.join(root, 'sfdx-project.json'),
      JSON.stringify({ packageDirectories: [{ path: 'force-app', default: true }], sourceApiVersion: apiVersion })
    );
    const args = [
      'project',
      'retrieve',
      'start',
      '--target-org',
      targetOrg,
      '--api-version',
      apiVersion,
      '--wait',
      '30',
      '--json',
    ];
    for (const member of members) args.push('--metadata', member.type + ':' + member.name);
    const response = JSON.parse(await command(args, root)) as RetrieveResult;
    const result = response.result;
    if (
      response.status !== 0 ||
      !result?.success ||
      !result.done ||
      result.status !== 'Succeeded' ||
      !result.id ||
      !Array.isArray(result.files) ||
      result.messages?.length
    )
      throw new Error('Incomplete comparison.');
    const current = await (await connect(targetOrg, apiVersion)).identity();
    if (current.orgId !== target.orgId || current.principal !== target.principal) throw new Error('Target changed.');
    return { target, retrieveId: result.id, digests: await readDigests(result.files, members, source) };
  } catch {
    throw new Error(
      'Cannot verify an unambiguous target retrieve for --skip-identical. Check the target and selected metadata.'
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
