import { mkdtemp, mkdir, realpath, rm, writeFile } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { expect } from 'chai';
import { afterEach, beforeEach, describe, it } from 'mocha';
import {
  SpecialDeploymentPlanExecutor,
  type SpecialDeploymentCommandRunner,
  type SpecialDeploymentPlanExecutorDependencies,
} from '../../../src/deployment/special-deployment-executor.js';
import type { SpecialDeploymentPlan } from '../../../src/deployment/special-deployment-plan.js';
import { buildCiPublishReportFacts } from '../../../src/reports/release-report-facts-factory.js';
import { LifecycleStateStore } from '../../../src/deployment/lifecycle-state-store.js';
import { buildLifecycleContext } from '../../../src/deployment/lifecycle-plan-fingerprint.js';

const ORG_ID = '00D000000000001EAA';
const USERNAME = 'release@example.com';

function lifecyclePlan(projectRoot: string, activate = true, agents = ['Support']): SpecialDeploymentPlan {
  return {
    success: true,
    projectRoot,
    apiVersion: '67.0',
    targetOrg: 'release',
    dryRun: false,
    autoActivate: activate,
    warnings: [],
    errors: [],
    phases: [
      {
        kind: 'agentforce-publish',
        label: 'Publish agents',
        components: agents.map((name) => `AiAuthoringBundle:${name}`),
        skipped: false,
        commands: agents.map((name) => ({
          tool: 'sf',
          args: ['agent', 'publish', 'authoring-bundle', '-n', name, '--json', '--skip-retrieve', '-o', 'release'],
          reason: 'Publish changed bundle',
        })),
      },
      {
        kind: 'agentforce-activate',
        label: 'Activate agents',
        components: activate ? agents.map((name) => `AiAuthoringBundle:${name}`) : [],
        skipped: !activate,
        commands: activate
          ? agents.map((name) => ({
              tool: 'sf',
              args: ['agent', 'activate', '-n', name, '--version', `<published-version:${name}>`, '-o', 'release'],
              reason: 'Activate only when explicitly requested',
            }))
          : [],
      },
    ],
  };
}

function executor(
  runCommand: SpecialDeploymentCommandRunner,
  overrides: Partial<SpecialDeploymentPlanExecutorDependencies> = {}
): SpecialDeploymentPlanExecutor {
  return new SpecialDeploymentPlanExecutor({
    runCommand,
    forceIgnoreStagingService: {
      prepare: async ({ projectRoot }) => ({ projectRoot, isStaged: false, cleanup: async () => undefined }),
    },
    lifecycle: { resolveTarget: async () => ({ orgId: ORG_ID, username: USERNAME }) },
    ...overrides,
  });
}

const published = (): Promise<{ stdout: string; stderr: string }> =>
  Promise.resolve({ stdout: '{"result":{"versionNumber":12}}', stderr: '' });

function rejected(code?: number): never {
  throw Object.assign(new Error('Provider operation failed'), code === undefined ? {} : { code });
}

describe('Durable Agentforce lifecycle execution', () => {
  let root: string;
  let source: string;
  let stateFile: string;

  beforeEach(async () => {
    root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'sd-lifecycle-execution-')));
    source = path.join(root, 'force-app', 'main', 'default', 'aiAuthoringBundles', 'Support', 'Support.agent');
    stateFile = path.join(root, '.smart-deployment', 'ci-publish', 'test.jsonl');
    await mkdir(path.dirname(source), { recursive: true });
    await writeFile(source, 'fixture version 1');
    await writeFile(
      path.join(root, 'sfdx-project.json'),
      JSON.stringify({ packageDirectories: [{ path: 'force-app', default: true }], sourceApiVersion: '67.0' })
    );
  });

  afterEach(async () => rm(root, { recursive: true, force: true }));

  it('recovers completed commands in a fresh executor without publishing or activating again', async () => {
    const first = await executor(published).execute(lifecyclePlan(root), { persist: true, stateFile });
    expect(first.success, first.errors.join(' ')).to.equal(true);
    let calls = 0;
    const resumed = await executor(async () => {
      calls += 1;
      return published();
    }).execute(lifecyclePlan(root), { persist: true, stateFile, resume: true });
    expect(resumed.success, resumed.errors.join(' ')).to.equal(true);
    expect(calls).to.equal(0);
    expect(resumed.resumedCommands).to.equal(2);
    expect(resumed.commands.map((command) => command.resumed)).to.deep.equal([true, true]);
    expect(resumed.publishedVersions).to.deep.equal([{ agent: 'Support', version: '12' }]);
    const facts = buildCiPublishReportFacts(lifecyclePlan(root), resumed);
    expect(facts.phases.every((phase) => phase.status === 'succeeded')).to.equal(true);
    expect(
      facts.phases.flatMap((phase) => phase.evidence ?? []).every((entry) => entry.exitCode === undefined)
    ).to.equal(true);
  });

  it('resumes an activation failure with the saved version and never repeats its publish', async () => {
    const first = await executor(async (command) =>
      command.args[1] === 'activate' ? rejected(17) : published()
    ).execute(lifecyclePlan(root), { persist: true, stateFile });
    expect(first.success).to.equal(false);
    expect(first.exitCode).to.equal(17);
    expect(first.failedPhase).to.equal('agentforce-activate');
    const calls: string[][] = [];
    const resumed = await executor(async (command) => {
      calls.push(command.args);
      return { stdout: 'activated', stderr: '' };
    }).execute(lifecyclePlan(root), { persist: true, stateFile, resume: true });
    expect(resumed.success, resumed.errors.join(' ')).to.equal(true);
    expect(calls).to.have.length(1);
    expect(calls[0]).to.include.members(['activate', '--version', '12', USERNAME]);
    expect(resumed.commands[0].resumed).to.equal(true);
    expect(resumed.commands[1].resumed).not.to.equal(true);
  });

  it('does not infer safe retry from a numeric publication failure', async () => {
    const first = await executor(async () => rejected(17)).execute(lifecyclePlan(root), { persist: true, stateFile });
    expect(first.success).to.equal(false);
    expect(first.exitCode).to.equal(17);
    let calls = 0;
    const resumed = await executor(async () => {
      calls += 1;
      return published();
    }).execute(lifecyclePlan(root), { persist: true, stateFile, resume: true });
    expect(resumed.blockedBeforeExecution).to.equal(true);
    expect(resumed.errors.join(' ')).to.match(/uncertain|reconcile/i);
    expect(calls).to.equal(0);
  });

  it('blocks after a successful process result without a usable version, even with activation disabled', async () => {
    const plan = lifecyclePlan(root, false);
    const first = await executor(async () => ({ stdout: '{"result":{}}', stderr: '' })).execute(plan, {
      persist: true,
      stateFile,
    });
    expect(first.success).to.equal(false);
    expect(first.failedPhase).to.equal('agentforce-publish');
    expect(first.errors.join(' ')).to.match(/version receipt/i);
    let calls = 0;
    const resumed = await executor(async () => {
      calls += 1;
      return published();
    }).execute(plan, { persist: true, stateFile, resume: true });
    expect(resumed.blockedBeforeExecution).to.equal(true);
    expect(calls).to.equal(0);
  });

  it('rejects another canonical org before invoking any command', async () => {
    const initial = await executor(published).execute(lifecyclePlan(root), { persist: true, stateFile });
    expect(initial.success, initial.errors.join(' ')).to.equal(true);
    let calls = 0;
    const result = await executor(
      async () => {
        calls += 1;
        return published();
      },
      {
        lifecycle: { resolveTarget: async () => ({ orgId: '00D000000000002EAA', username: USERNAME }) },
      }
    ).execute(lifecyclePlan(root), { persist: true, stateFile, resume: true });
    expect(result.blockedBeforeExecution).to.equal(true);
    expect(result.success).to.equal(false);
    expect(calls).to.equal(0);
  });

  it('rejects changed source bytes before invoking any command', async () => {
    const initial = await executor(published).execute(lifecyclePlan(root), { persist: true, stateFile });
    expect(initial.success, initial.errors.join(' ')).to.equal(true);
    await writeFile(source, 'fixture version 2');
    let calls = 0;
    const result = await executor(async () => {
      calls += 1;
      return published();
    }).execute(lifecyclePlan(root), {
      persist: true,
      stateFile,
      resume: true,
    });
    expect(result.blockedBeforeExecution).to.equal(true);
    expect(result.success).to.equal(false);
    expect(calls).to.equal(0);
  });

  it('rejects changing activation policy while resuming', async () => {
    const initial = await executor(published).execute(lifecyclePlan(root, false), { persist: true, stateFile });
    expect(initial.success, initial.errors.join(' ')).to.equal(true);
    let calls = 0;
    const result = await executor(async () => {
      calls += 1;
      return published();
    }).execute(lifecyclePlan(root, true), {
      persist: true,
      stateFile,
      resume: true,
    });
    expect(result.blockedBeforeExecution).to.equal(true);
    expect(calls).to.equal(0);
  });

  it('keeps activation disabled for a publish-only plan', async () => {
    const calls: string[][] = [];
    const result = await executor(async (command) => {
      calls.push(command.args);
      return published();
    }).execute(lifecyclePlan(root, false), { persist: true, stateFile });
    expect(result.success, result.errors.join(' ')).to.equal(true);
    expect(calls).to.have.length(1);
    expect(calls[0][1]).to.equal('publish');
    expect(result.skippedPhases).to.include('agentforce-activate');
  });

  it('does not mark an uninvoked command uncertain when staging fails', async () => {
    let calls = 0;
    const first = await executor(
      async () => {
        calls += 1;
        return published();
      },
      {
        forceIgnoreStagingService: {
          prepare: async () => {
            throw new Error('Staging rejected');
          },
        },
      }
    ).execute(lifecyclePlan(root), { persist: true, stateFile });
    expect(first.success).to.equal(false);
    expect(calls).to.equal(0);
    const resumed = await executor(published).execute(lifecyclePlan(root), { persist: true, stateFile, resume: true });
    expect(resumed.success, resumed.errors.join(' ')).to.equal(true);
    expect(resumed.resumedCommands ?? 0).to.equal(0);
  });

  it('pins subprocess target selectors to the verified canonical username', async () => {
    const selectors: string[] = [];
    const identities: string[] = [];
    const result = await executor(
      async (command) => {
        const index = command.args.findIndex((arg) => arg === '-o' || arg === '--target-org');
        selectors.push(command.args[index + 1]);
        return published();
      },
      {
        lifecycle: {
          resolveTarget: async (target) => {
            identities.push(target);
            return { orgId: ORG_ID, username: USERNAME };
          },
        },
      }
    ).execute(lifecyclePlan(root), { persist: true, stateFile });
    expect(result.success, result.errors.join(' ')).to.equal(true);
    expect(selectors).to.deep.equal([USERNAME, USERNAME]);
    expect(identities).to.deep.equal(['release', USERNAME, USERNAME]);
  });

  it('stops before command execution if the resolved identity changes during the run', async () => {
    let resolutions = 0;
    let calls = 0;
    const result = await executor(
      async () => {
        calls += 1;
        return published();
      },
      {
        lifecycle: {
          resolveTarget: async () => ({
            orgId: ++resolutions === 1 ? ORG_ID : '00D000000000002EAA',
            username: USERNAME,
          }),
        },
      }
    ).execute(lifecyclePlan(root), { persist: true, stateFile });
    expect(result.success).to.equal(false);
    expect(result.errors.join(' ')).to.match(/identity changed/i);
    expect(calls).to.equal(0);
  });

  it('keeps recovered, failed and unexecuted command evidence aligned within a phase', async () => {
    const plan = lifecyclePlan(root, false, ['Support', 'Sales', 'Service']);
    let staged = 0;
    const initial = await executor(published, {
      forceIgnoreStagingService: {
        prepare: async ({ projectRoot }) => {
          if (++staged === 2) throw new Error('Staging interrupted');
          return { projectRoot, isStaged: false, cleanup: async () => undefined };
        },
      },
    }).execute(plan, { persist: true, stateFile });
    expect(initial.success).to.equal(false);
    const resumed = await executor(async () => rejected(23)).execute(plan, { persist: true, stateFile, resume: true });
    expect(resumed.success).to.equal(false);
    expect(resumed.commands).to.have.length(2);
    expect(resumed.commands[0].resumed).to.equal(true);
    expect(resumed.commands[1].exitCode).to.equal(23);
    const facts = buildCiPublishReportFacts(plan, resumed);
    expect(facts.phases[0].status).to.equal('failed');
    expect(facts.phases[0].evidence?.map((entry) => entry.exitCode)).to.deep.equal([undefined, 23, undefined]);
    expect(facts.phases[1].status).to.equal('skipped');
  });
  it('does not execute a remote command when its started receipt cannot be saved', async () => {
    let calls = 0;
    const result = await executor(
      async () => {
        calls += 1;
        return published();
      },
      {
        lifecycle: {
          resolveTarget: async () => ({ orgId: ORG_ID, username: USERNAME }),
          store: {
            open: async ({ context }) => ({
              context,
              receipts: new Map(),
              started: async () => {
                throw new Error('State write failed');
              },
              succeeded: async () => undefined,
              failed: async () => undefined,
              close: async () => undefined,
            }),
          },
        },
      }
    ).execute(lifecyclePlan(root), { persist: true, stateFile });
    expect(result.success).to.equal(false);
    expect(result.errors.join(' ')).to.include('State write failed');
    expect(calls).to.equal(0);
  });

  it('does not activate or mark retryable when the successful publish receipt cannot be saved', async () => {
    let calls = 0;
    let failedWrites = 0;
    const result = await executor(
      async () => {
        calls += 1;
        return published();
      },
      {
        lifecycle: {
          resolveTarget: async () => ({ orgId: ORG_ID, username: USERNAME }),
          store: {
            open: async ({ context }) => ({
              context,
              receipts: new Map(),
              started: async () => undefined,
              succeeded: async () => {
                throw new Error('Receipt sync failed');
              },
              failed: async () => {
                failedWrites += 1;
              },
              close: async () => undefined,
            }),
          },
        },
      }
    ).execute(lifecyclePlan(root), { persist: true, stateFile });
    expect(result.success).to.equal(false);
    expect(result.failedPhase).to.equal('agentforce-publish');
    expect(result.skippedPhases).to.include('agentforce-activate');
    expect(calls).to.equal(1);
    expect(failedWrites).to.equal(0);
  });
  for (const scenario of ['failed-publish', 'foreign-version', 'out-of-order']) {
    it(`rejects a well-formed but semantically invalid journal: ${scenario}`, async () => {
      const plan = lifecyclePlan(root);
      const context = await buildLifecycleContext(plan, ORG_ID);
      const session = await new LifecycleStateStore().open({ filePath: stateFile, context, resume: false });
      try {
        if (scenario !== 'out-of-order') {
          await session.started('0:0');
          if (scenario === 'failed-publish') await session.failed('0:0');
          else await session.succeeded('0:0', '12');
        }
        if (scenario !== 'failed-publish') {
          await session.started('1:0');
          await session.succeeded('1:0', scenario === 'foreign-version' ? '99' : undefined);
        }
      } finally {
        await session.close();
      }
      let calls = 0;
      const result = await executor(async () => {
        calls += 1;
        return published();
      }).execute(plan, {
        persist: true,
        stateFile,
        resume: true,
      });
      expect(result.success).to.equal(false);
      expect(result.blockedBeforeExecution).to.equal(true);
      expect(calls).to.equal(0);
    });
  }

  it('uses the canonical project root for the default journal through a system temp alias', async () => {
    const aliasRoot = path.join(os.tmpdir(), path.basename(root));
    const first = await executor(published).execute(lifecyclePlan(aliasRoot), { persist: true });
    expect(first.success, first.errors.join(' ')).to.equal(true);
    let calls = 0;
    const resumed = await executor(async () => {
      calls += 1;
      return published();
    }).execute(lifecyclePlan(root), {
      persist: true,
      resume: true,
    });
    expect(resumed.success, resumed.errors.join(' ')).to.equal(true);
    expect(resumed.resumedCommands).to.equal(2);
    expect(calls).to.equal(0);
  });
  it('does not persist or activate a version chosen from conflicting provider fields', async () => {
    let calls = 0;
    const result = await executor(async () => {
      calls += 1;
      return { stdout: '{"version":1,"result":{"versionNumber":12}}', stderr: '' };
    }).execute(lifecyclePlan(root), { persist: true, stateFile });
    expect(result.success).to.equal(false);
    expect(result.failedPhase).to.equal('agentforce-publish');
    expect(calls).to.equal(1);
  });
  it('rejects unsupported persistent provider commands before any earlier remote mutation', async () => {
    const plan = lifecyclePlan(root);
    plan.phases.push({
      kind: 'omnistudio-vlocity',
      label: 'OmniStudio',
      components: [],
      skipped: false,
      commands: [{ tool: 'vlocity', args: ['packDeploy'], reason: 'Deploy OmniStudio' }],
    });
    let calls = 0;
    const result = await executor(async () => {
      calls += 1;
      return published();
    }).execute(plan, {
      persist: true,
      stateFile,
    });
    expect(result.success).to.equal(false);
    expect(result.blockedBeforeExecution).to.equal(true);
    expect(calls).to.equal(0);
  });
});
