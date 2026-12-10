import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { ReferenceTargetContext } from '../types/reference-resolution.js';
import { nativePageArtifacts, type NativePageIdentity, type NativePageSource } from './native-page-artifacts.js';
export type { NativePageSource } from './native-page-artifacts.js';

const run = promisify(execFile);
export type NativePageValidation = { jobId?: string; succeeded: boolean };
export type NativePageValidator = (
  pages: readonly NativePageSource[],
  targetOrg: string,
  target: ReferenceTargetContext
) => Promise<NativePageValidation>;

type NativeResult = {
  id?: string;
  status?: string;
  checkOnly?: boolean;
  done?: boolean;
  createdBy?: string;
  numberComponentErrors?: number;
  details?: {
    componentSuccesses?: Array<{ fullName?: string; componentType?: string; created?: boolean; success?: boolean }>;
  };
};

export function acceptedNativePages(
  result: NativeResult | undefined,
  identities: readonly NativePageIdentity[],
  principal: string
): boolean {
  if (
    !result?.id ||
    result.status !== 'Succeeded' ||
    result.checkOnly !== true ||
    result.done !== true ||
    !/^005[A-Za-z0-9]{12}(?:[A-Za-z0-9]{3})?$/.test(principal) ||
    (result.createdBy !== principal && result.createdBy !== principal.slice(0, 15)) ||
    result.numberComponentErrors !== 0 ||
    identities.length === 0
  )
    return false;
  const successes = result.details?.componentSuccesses ?? [];
  return identities.every(
    ({ name, type }) =>
      successes.filter(
        (item) =>
          item.fullName === name &&
          item.componentType === type &&
          item.created === (type === 'FlexiPage' || type === 'Layout') &&
          item.success === true
      ).length === 1
  );
}

/** CheckOnly validates fresh pages/layouts or an existing workspace without persisting changes. */
export type NativeValidationCommand = (args: string[], cwd: string) => Promise<string>;
const executeNativeValidation: NativeValidationCommand = async (args, cwd) =>
  (await run('sf', args, { cwd, maxBuffer: 16 * 1024 * 1024 })).stdout;

export function createNativePageValidator(
  execute: NativeValidationCommand = executeNativeValidation
): NativePageValidator {
  return async (pages, targetOrg, target) => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'sd-page-validation-'));
    try {
      const directory = path.join(root, 'force-app');
      await mkdir(directory, { recursive: true });
      await writeFile(
        path.join(root, 'sfdx-project.json'),
        JSON.stringify({
          packageDirectories: [{ path: 'force-app', default: true }],
          sourceApiVersion: target.apiVersion,
        })
      );
      const artifacts = pages.flatMap((page) =>
        nativePageArtifacts(page, randomUUID().replaceAll('-', '').slice(0, 24))
      );
      const files = new Map<string, string>();
      for (const artifact of artifacts) {
        if (files.has(artifact.relativePath) && files.get(artifact.relativePath) !== artifact.xml)
          throw new Error('Conflicting native validation source snapshots');
        files.set(artifact.relativePath, artifact.xml);
      }
      await Promise.all(
        [...files].map(async ([relativePath, xml]) => {
          const filePath = path.join(directory, relativePath);
          await mkdir(path.dirname(filePath), { recursive: true });
          await writeFile(filePath, xml);
        })
      );
      try {
        const output = await execute(
          [
            'project',
            'deploy',
            'start',
            '--source-dir',
            directory,
            '--target-org',
            targetOrg,
            '--api-version',
            target.apiVersion,
            '--dry-run',
            '--test-level',
            'NoTestRun',
            '--wait',
            '60',
            '--json',
          ],
          root
        );
        const parsed = JSON.parse(output) as { status?: number; result?: NativeResult };
        return {
          jobId: parsed.result?.id,
          succeeded: parsed.status === 0 && acceptedNativePages(parsed.result, artifacts, target.principal),
        };
      } catch {
        return { succeeded: false };
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  };
}

export const validateNativePages = createNativePageValidator();
