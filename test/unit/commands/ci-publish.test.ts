import { mkdtemp, readFile, rm } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { expect } from 'chai';
import { afterEach, describe, it } from 'mocha';
import CiPublish from '../../../src/commands/ci-publish.js';
import { SpecialDeploymentPlanExecutor } from '../../../src/deployment/special-deployment-executor.js';
import {
  SpecialDeploymentPlanService,
  type SpecialDeploymentPlan,
} from '../../../src/deployment/special-deployment-plan.js';

type ParseResult = {
  flags: Record<string, unknown>;
  args: Record<string, unknown>;
  argv: string[];
  raw: unknown[];
  metadata: {
    flags: Record<string, unknown>;
    args: Record<string, unknown>;
  };
  nonExistentFlags: string[];
  _runtime: unknown;
};

type CiPublishCommandTestDouble = {
  parse: () => Promise<ParseResult>;
  log: (message?: string) => void;
  warn: (message?: string | Error) => void;
  error: (message: string, options?: { exit?: number }) => never;
};

function plan(overrides: Partial<SpecialDeploymentPlan> = {}): SpecialDeploymentPlan {
  return {
    success: true,
    projectRoot: '/tmp/sfdx-project',
    apiVersion: '66.0',
    since: 'abc123',
    dryRun: true,
    autoActivate: false,
    phases: [
      {
        kind: 'agentforce-publish',
        label: 'Phase 2: Agentforce authoring bundle publish',
        components: ['AiAuthoringBundle:SupportAgent'],
        commands: [
          {
            tool: 'sf',
            args: ['agent', 'publish', 'authoring-bundle', '-n', 'SupportAgent', '--skip-retrieve'],
            reason: 'test',
          },
        ],
        skipped: false,
      },
    ],
    warnings: [],
    errors: [],
    ...overrides,
  };
}

describe('CiPublishCommand', () => {
  const originalBuildPlan = Object.getOwnPropertyDescriptor(SpecialDeploymentPlanService.prototype, 'buildPlan')
    ?.value as typeof SpecialDeploymentPlanService.prototype.buildPlan | undefined;
  const originalExecute = Object.getOwnPropertyDescriptor(SpecialDeploymentPlanExecutor.prototype, 'execute')?.value as
    | typeof SpecialDeploymentPlanExecutor.prototype.execute
    | undefined;

  afterEach(() => {
    Object.defineProperty(SpecialDeploymentPlanService.prototype, 'buildPlan', {
      value: originalBuildPlan,
      writable: true,
    });
    Object.defineProperty(SpecialDeploymentPlanExecutor.prototype, 'execute', {
      value: originalExecute,
      writable: true,
    });
  });

  it('returns the coordinated publish plan without executing external commands', async () => {
    let receivedOptions: unknown;
    SpecialDeploymentPlanService.prototype.buildPlan = async function buildPlanMock(options) {
      receivedOptions = options;
      return plan({ targetOrg: 'release-org' });
    };

    const command = new CiPublish([], {} as never);
    const logs: string[] = [];
    (command as unknown as CiPublishCommandTestDouble).parse = async () => ({
      flags: {
        'source-path': 'force-app',
        since: 'abc123',
        'target-org': 'release-org',
        'dry-run': true,
        'auto-activate': false,
      },
      args: {},
      argv: [],
      raw: [],
      metadata: { flags: {}, args: {} },
      nonExistentFlags: [],
      _runtime: {},
    });
    (command as unknown as CiPublishCommandTestDouble).log = (message?: string) => {
      if (message) logs.push(message);
    };
    (command as unknown as CiPublishCommandTestDouble).warn = (message?: string | Error) => {
      logs.push(String(message));
    };

    const result = await command.run();

    expect(receivedOptions).to.deep.equal({
      sourcePath: 'force-app',
      since: 'abc123',
      targetOrg: 'release-org',
      dryRun: true,
      autoActivate: false,
    });
    expect(result.phases[0]?.commands[0]?.args).to.include.members(['agent', 'publish', 'authoring-bundle']);
    expect(logs).to.include('Coordinated publish plan');
    expect(logs).to.include('Target Org: release-org');
    expect(logs.some((message) => message.includes('sf agent publish authoring-bundle'))).to.equal(true);
    expect(result.releaseReport?.schemaVersion).to.equal('1.1');
    expect(result.releaseReport?.outcome).to.equal('skipped');
    expect(result.releaseReport?.items[0]).to.deep.include({
      metadataType: 'AiAuthoringBundle',
      fullName: 'SupportAgent',
      operation: 'publish',
      status: 'skipped',
    });
  });

  it('executes the plan when dry-run is disabled', async () => {
    let executedPlan: SpecialDeploymentPlan | undefined;
    let executionOptions: unknown;
    SpecialDeploymentPlanService.prototype.buildPlan = async function buildPlanMock() {
      return plan({ dryRun: false });
    };
    SpecialDeploymentPlanExecutor.prototype.execute = async function executeMock(nextPlan, options) {
      executedPlan = nextPlan;
      executionOptions = options;
      return {
        success: true,
        completedPhases: ['agentforce-publish'],
        skippedPhases: [],
        errors: [],
        commands: [],
      };
    };

    const command = new CiPublish([], {} as never);
    const logs: string[] = [];
    (command as unknown as CiPublishCommandTestDouble).parse = async () => ({
      flags: { 'dry-run': false, 'auto-activate': false },
      args: {},
      argv: [],
      raw: [],
      metadata: { flags: {}, args: {} },
      nonExistentFlags: [],
      _runtime: {},
    });
    (command as unknown as CiPublishCommandTestDouble).log = (message?: string) => {
      if (message) logs.push(message);
    };
    (command as unknown as CiPublishCommandTestDouble).warn = (message?: string | Error) => {
      logs.push(String(message));
    };

    const result = await command.run();

    expect(executedPlan?.projectRoot).to.equal(result.projectRoot);
    expect(executionOptions).to.deep.equal({ persist: true, resume: false, stateFile: undefined });
    expect(result.releaseReport?.outcome).to.equal('succeeded');
    expect(result.releaseReport?.phases[0]?.status).to.equal('succeeded');
    expect(result.releaseReportPath).to.match(/release-report\.json$/u);
    expect(logs).to.include('Coordinated publish execution completed successfully.');
  });

  it('passes explicit resume options and returns recovered version facts', async () => {
    const projectRoot = await mkdtemp(path.join(os.tmpdir(), 'ci-publish-resume-'));
    let executionOptions: unknown;
    SpecialDeploymentPlanService.prototype.buildPlan = async () => plan({ projectRoot, dryRun: false });
    SpecialDeploymentPlanExecutor.prototype.execute = async (_plan, options) => {
      executionOptions = options;
      return {
        success: true,
        completedPhases: ['agentforce-publish'],
        skippedPhases: [],
        errors: [],
        commands: [],
        resumedCommands: 1,
        publishedVersions: [{ agent: 'SupportAgent', version: '7' }],
      };
    };
    const command = new CiPublish([], {} as never);
    const double = command as unknown as CiPublishCommandTestDouble;
    double.parse = async () => ({
      flags: { 'dry-run': false, resume: true, 'state-file': '.smart-deployment/run.jsonl' },
      args: {},
      argv: [],
      raw: [],
      metadata: { flags: {}, args: {} },
      nonExistentFlags: [],
      _runtime: {},
    });
    double.log = () => undefined;
    double.warn = () => undefined;
    try {
      const result = await command.run();
      expect(executionOptions).to.deep.equal({ persist: true, resume: true, stateFile: '.smart-deployment/run.jsonl' });
      expect(result.lifecycle).to.deep.equal({
        resumedCommands: 1,
        publishedVersions: [{ agent: 'SupportAgent', version: '7' }],
      });
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it('rejects resume during dry-run before planning or execution', async () => {
    let planned = false;
    SpecialDeploymentPlanService.prototype.buildPlan = async () => {
      planned = true;
      return plan();
    };
    const command = new CiPublish([], {} as never);
    const double = command as unknown as CiPublishCommandTestDouble;
    double.parse = async () => ({
      flags: { resume: true },
      args: {},
      argv: [],
      raw: [],
      metadata: { flags: {}, args: {} },
      nonExistentFlags: [],
      _runtime: {},
    });
    double.error = (message) => {
      throw new Error(message);
    };
    let error: unknown;
    try {
      await command.run();
    } catch (caught) {
      error = caught;
    }
    expect(String(error)).to.include('require --no-dry-run');
    expect(planned).to.equal(false);
  });

  it('persists a failed report before preserving the command failure', async () => {
    const projectRoot = await mkdtemp(path.join(os.tmpdir(), 'ci-publish-report-failure-'));
    SpecialDeploymentPlanService.prototype.buildPlan = async function buildPlanMock() {
      return plan({ projectRoot, dryRun: false });
    };
    SpecialDeploymentPlanExecutor.prototype.execute = async function executeMock() {
      return {
        success: false,
        completedPhases: [],
        skippedPhases: [],
        failedPhase: 'agentforce-publish',
        exitCode: 17,
        errors: ['Agentforce publish failed.'],
        commands: [],
      };
    };

    let reportedExit: number | undefined;
    const command = new CiPublish([], {} as never);
    (command as unknown as CiPublishCommandTestDouble).parse = async () => ({
      flags: { 'dry-run': false, 'auto-activate': false },
      args: {},
      argv: [],
      raw: [],
      metadata: { flags: {}, args: {} },
      nonExistentFlags: [],
      _runtime: {},
    });
    (command as unknown as CiPublishCommandTestDouble).log = () => undefined;
    (command as unknown as CiPublishCommandTestDouble).warn = () => undefined;
    (command as unknown as CiPublishCommandTestDouble).error = (message: string, options) => {
      reportedExit = options?.exit;
      throw new Error(message);
    };

    let thrownError: Error | undefined;
    try {
      await command.run();
    } catch (error) {
      thrownError = error as Error;
    }

    const report = JSON.parse(
      await readFile(path.join(projectRoot, '.smart-deployment', 'reports', 'release-report.json'), 'utf8')
    ) as { outcome: string; phases: Array<{ id: string; status: string }> };
    expect(thrownError?.message).to.equal('Agentforce publish failed.');
    expect(report.outcome).to.equal('failed');
    expect(reportedExit).to.equal(17);
    expect(report.phases.find((phase) => phase.id === 'agentforce-publish')).to.deep.include({
      id: 'agentforce-publish',
      status: 'failed',
    });
    await rm(projectRoot, { recursive: true, force: true });
  });

  it('reports a plan blocked before execution distinctly, listing every error (security review N1)', async () => {
    const projectRoot = await mkdtemp(path.join(os.tmpdir(), 'ci-publish-blocked-'));
    SpecialDeploymentPlanService.prototype.buildPlan = async function buildPlanMock() {
      return plan({ projectRoot, dryRun: false });
    };
    SpecialDeploymentPlanExecutor.prototype.execute = async function executeMock() {
      return {
        success: false,
        completedPhases: [],
        skippedPhases: [],
        errors: [
          'MatchingRules and DuplicateRule cannot be deployed yet: target-org retrieve, validate, and rule-behavior evidence is required before enabling deployment for: MatchingRules:Account',
          'DuplicateRule Account.Rule references missing local matching rule Account.Rule',
        ],
        commands: [],
        blockedBeforeExecution: true,
      };
    };

    const command = new CiPublish([], {} as never);
    const logs: string[] = [];
    (command as unknown as CiPublishCommandTestDouble).parse = async () => ({
      flags: { 'dry-run': false, 'auto-activate': false },
      args: {},
      argv: [],
      raw: [],
      metadata: { flags: {}, args: {} },
      nonExistentFlags: [],
      _runtime: {},
    });
    (command as unknown as CiPublishCommandTestDouble).log = (message?: string) => {
      if (message) logs.push(message);
    };
    (command as unknown as CiPublishCommandTestDouble).warn = (message?: string | Error) => {
      logs.push(String(message));
    };
    (command as unknown as CiPublishCommandTestDouble).error = (message: string) => {
      throw new Error(message);
    };

    let thrownError: Error | undefined;
    try {
      await command.run();
    } catch (error) {
      thrownError = error as Error;
    }

    // Never claims a phase ran or an exit code exists for a plan blocked before any command.
    expect(logs.some((message) => message.includes('blocked before any command ran'))).to.equal(true);
    expect(logs.some((message) => message.includes('phase unknown'))).to.equal(false);
    expect(logs.some((message) => message.includes('exit code unknown'))).to.equal(false);
    expect(logs.some((message) => message.includes('MatchingRules:Account'))).to.equal(true);
    expect(logs.some((message) => message.includes('references missing local matching rule'))).to.equal(true);
    expect(thrownError?.message).to.include('blocked before any command ran');
    expect(thrownError?.message).to.include('MatchingRules:Account');
    expect(thrownError?.message).to.include('references missing local matching rule');
    await rm(projectRoot, { recursive: true, force: true });
  });
});
