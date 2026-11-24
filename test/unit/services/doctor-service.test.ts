import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { expect } from 'chai';
import { afterEach, beforeEach, describe, it } from 'mocha';
import { createDoctorProbes } from '../../../src/services/doctor-environment.js';
import { runDoctor } from '../../../src/services/doctor-service.js';
import type { DoctorProbe, DoctorStatus } from '../../../src/types/doctor.js';

const probe = (id: DoctorProbe['id'], status: DoctorStatus): DoctorProbe => ({
  id,
  run: async () => status,
  remediation: 'Correct this check.',
});

describe('doctor diagnostics', () => {
  it('aggregates warnings without failing and omits remediation on passing checks', async () => {
    expect(await runDoctor([probe('node', 'pass'), probe('target', 'warn')])).to.deep.equal({
      schemaVersion: '1.0',
      status: 'warn',
      checks: [
        { id: 'node', status: 'pass' },
        { id: 'target', status: 'warn', remediation: 'Correct this check.' },
      ],
    });
  });

  it('continues after failures and excludes raw provider errors', async () => {
    const failing = probe('sf', 'fail');
    failing.run = async () => {
      throw new Error('secret token and /private/user/path');
    };
    const result = await runDoctor([failing, probe('node', 'pass')]);
    expect(result.status).to.equal('fail');
    expect(result.checks).to.have.length(2);
    expect(JSON.stringify(result)).not.to.include('secret');
    expect(await runDoctor([probe('node', 'pass')])).to.deep.equal({
      schemaVersion: '1.0',
      status: 'pass',
      checks: [{ id: 'node', status: 'pass' }],
    });
  });
});

describe('doctor local environment checks', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'sd-doctor-'));
    await mkdir(path.join(root, 'force-app'));
    await writeFile(
      path.join(root, 'sfdx-project.json'),
      JSON.stringify({
        packageDirectories: [{ path: 'force-app', default: true }],
        sourceApiVersion: '67.0',
      })
    );
  });
  afterEach(async () => rm(root, { recursive: true, force: true }));

  async function localChecks() {
    // Never execute external commands or connect to an org in these tests.
    return runDoctor(createDoctorProbes({ sourcePath: root }).filter((item) => !['sf', 'git'].includes(item.id)));
  }

  it('checks real project structure without creating reports and leaves target unchecked', async () => {
    const result = await localChecks();
    expect(result.checks.find((item) => item.id === 'project')?.status).to.equal('pass');
    expect(result.checks.find((item) => item.id === 'reports')?.status).to.equal('pass');
    expect(result.checks.find((item) => item.id === 'target')?.status).to.equal('warn');
    let created = false;
    try {
      await readFile(path.join(root, '.smart-deployment/reports/release-report.json'));
      created = true;
    } catch {
      /* Expected absent report. */
    }
    expect(created).to.equal(false);
  });

  it('fails inconsistent API versions and malformed configuration independently', async () => {
    await writeFile(path.join(root, '.smart-deployment.json'), JSON.stringify({ source: { apiVersion: '66.0' } }));
    expect((await localChecks()).checks.find((item) => item.id === 'api')?.status).to.equal('fail');
    await writeFile(path.join(root, '.smart-deployment.json'), '{invalid');
    const result = await localChecks();
    expect(result.checks.find((item) => item.id === 'config')?.status).to.equal('fail');
    expect(result.checks.find((item) => item.id === 'reports')?.status).to.equal('warn');
    expect(JSON.stringify(result)).not.to.include(root);
  });

  it('detects non-directory report ancestors without writing files', async () => {
    await writeFile(path.join(root, 'blocked'), 'existing content');
    await writeFile(
      path.join(root, '.smart-deployment.json'),
      JSON.stringify({ ci: { preset: { reportDir: 'blocked/reports' } } })
    );
    expect((await localChecks()).checks.find((item) => item.id === 'reports')?.status).to.equal('fail');
    expect(await readFile(path.join(root, 'blocked'), 'utf8')).to.equal('existing content');
  });
});
