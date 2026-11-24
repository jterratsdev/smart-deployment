import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { Org, SfProject } from '@salesforce/core';
import { metadataCapabilityRegistry } from '../analysis/metadata-capability-registry.js';
import { loadRepoConfigStrict, type DeploymentConfig } from '../config/repo-config.js';
import { ReleaseReportStore } from '../reports/release-report-store.js';
import type { DoctorOptions, DoctorProbe, DoctorStatus } from '../types/doctor.js';

const executeFile = promisify(execFile);

export function createDoctorProbes(options: DoctorOptions): DoctorProbe[] {
  let project: SfProject | undefined;
  let config: DeploymentConfig | undefined;
  const root = (): string => project?.getPath() ?? path.resolve(options.sourcePath ?? process.cwd());
  return [
    {
      id: 'node',
      run: () => Promise.resolve(Number(process.versions.node.split('.')[0]) >= 20 ? 'pass' : 'fail'),
      remediation: 'Install Node.js 20 or later.',
    },
    {
      id: 'sf',
      run: async (): Promise<DoctorStatus> => {
        await executeFile('sf', ['--version'], { timeout: 15_000 });
        return 'pass';
      },
      remediation: 'Install Salesforce CLI and ensure sf is available on PATH.',
    },
    {
      id: 'project',
      run: async (): Promise<DoctorStatus> => {
        project = await SfProject.resolve(options.sourcePath);
        const directories = project.getPackageDirectories();
        if (directories.length === 0) return 'fail';
        await Promise.all(
          directories.map(async (directory) => {
            if (!(await stat(path.resolve(root(), directory.path))).isDirectory())
              throw new Error('Invalid package directory');
          })
        );
        return 'pass';
      },
      remediation: 'Select a Salesforce project with existing package directories using --source-path.',
    },
    {
      id: 'config',
      run: async (): Promise<DoctorStatus> => {
        if (!project) return 'warn';
        config = await loadRepoConfigStrict(root());
        return 'pass';
      },
      remediation: 'Correct .smart-deployment.json or select a valid project.',
    },
    {
      id: 'api',
      run: () => Promise.resolve(checkApi(project, config)),
      remediation: 'Align sourceApiVersion with source.apiVersion and review capability evidence for that API version.',
    },
    {
      id: 'git',
      run: async (): Promise<DoctorStatus> => {
        const result = await executeFile('git', ['-C', root(), 'rev-parse', '--show-toplevel'], { timeout: 15_000 });
        return path.resolve(result.stdout.trim()) === root() ? 'pass' : 'warn';
      },
      remediation:
        'Confirm the selected Salesforce project and Git repository root are the intended canonical checkout.',
    },
    {
      id: 'reports',
      run: async (): Promise<DoctorStatus> => {
        if (!project || !config) return 'warn';
        const reportPath = new ReleaseReportStore().resolvePath({
          projectRoot: root(),
          reportDir: config.ci?.preset?.reportDir,
        });
        return checkWritableDestination(reportPath);
      },
      remediation: 'Grant write access to the release report destination or configure ci.preset.reportDir.',
    },
    {
      id: 'target',
      run: async (): Promise<DoctorStatus> => {
        if (!options.targetOrg) return 'warn';
        const org = await Org.create({ aliasOrUsername: options.targetOrg });
        await org.getConnection().identity();
        return 'pass';
      },
      remediation: 'Authenticate the intended target and pass --target-org to verify access.',
    },
  ];
}

function checkApi(project: SfProject | undefined, config: DeploymentConfig | undefined): DoctorStatus {
  if (!project || !config) return 'warn';
  const api = project.getSfProjectJson().getContents().sourceApiVersion;
  if (typeof api !== 'string' || !/^\d+\.0$/.test(api)) return 'fail';
  if (config.source?.apiVersion && config.source.apiVersion !== api) return 'fail';
  return metadataCapabilityRegistry.list().some((entry) => entry.apiVersion === api) ? 'pass' : 'warn';
}

async function checkWritableDestination(destination: string, candidate = destination): Promise<DoctorStatus> {
  try {
    const entry = await stat(candidate);
    if (candidate !== destination && !entry.isDirectory()) return 'fail';
    if (candidate === destination && !entry.isFile()) return 'fail';
    await access(candidate, constants.W_OK);
    // Atomic replacement also needs write access on an existing file's parent.
    if (candidate === destination) await access(path.dirname(candidate), constants.W_OK);
    return 'pass';
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return 'fail';
    const parent = path.dirname(candidate);
    return parent === candidate ? 'fail' : checkWritableDestination(destination, parent);
  }
}
