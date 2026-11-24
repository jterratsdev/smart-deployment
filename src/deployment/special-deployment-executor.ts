import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type {
  SpecialDeploymentCommand,
  SpecialDeploymentPhase,
  SpecialDeploymentPlan,
} from './special-deployment-plan.js';
import {
  LifecycleExecution,
  type LifecycleExecutionOptions,
  type LifecycleExecutionDependencies,
} from './lifecycle-execution.js';
import { prepareCommand } from './special-deployment-command-preparer.js';
import { findPublishedVersion } from './published-agent-version.js';
import { ForceIgnoreStagingService } from './forceignore-staging-service.js';

const execFileAsync = promisify(execFile);

export type SpecialDeploymentCommandResult = {
  phaseKind: string;
  phaseLabel: string;
  command: SpecialDeploymentCommand;
  success: boolean;
  stdout: string;
  stderr: string;
  exitCode?: number;
  resumed?: boolean;
};

export type SpecialDeploymentExecutionResult = {
  success: boolean;
  completedPhases: string[];
  skippedPhases: string[];
  failedPhase?: string;
  exitCode?: number;
  errors: string[];
  commands: SpecialDeploymentCommandResult[];
  publishedVersions?: Array<{ agent: string; version: string }>;
  resumedCommands?: number;
  /**
   * `true` when {@link SpecialDeploymentPlanExecutor.execute} refused the plan before running
   * any command (AC-004 / security review F1: the incoming plan already had `success: false`
   * or a non-empty `errors` array). Distinguishes this case from a command that actually ran
   * and failed, so a caller does not report a phase/exit code that never existed (N1).
   */
  blockedBeforeExecution?: boolean;
};

export type SpecialDeploymentCommandRunner = (
  command: SpecialDeploymentCommand,
  cwd: string
) => Promise<{ stdout: string; stderr: string }>;

export type SpecialDeploymentPlanExecutorDependencies = {
  runCommand?: SpecialDeploymentCommandRunner;
  forceIgnoreStagingService?: ForceIgnoreStagingService;
  lifecycle?: LifecycleExecutionDependencies;
};

type ExecFileFailure = {
  code?: number | string;
  stdout?: string;
  stderr?: string;
  message?: string;
};

export class SpecialDeploymentPlanExecutor {
  private readonly runCommand: SpecialDeploymentCommandRunner;
  private readonly forceIgnoreStagingService: ForceIgnoreStagingService;
  private readonly lifecycleDependencies: LifecycleExecutionDependencies;

  public constructor(dependencies: SpecialDeploymentCommandRunner | SpecialDeploymentPlanExecutorDependencies = {}) {
    const resolved = typeof dependencies === 'function' ? { runCommand: dependencies } : dependencies;
    this.runCommand = resolved.runCommand ?? defaultCommandRunner;
    this.forceIgnoreStagingService = resolved.forceIgnoreStagingService ?? new ForceIgnoreStagingService();
    this.lifecycleDependencies = resolved.lifecycle ?? {};
  }

  public async execute(
    plan: SpecialDeploymentPlan,
    options: LifecycleExecutionOptions = {}
  ): Promise<SpecialDeploymentExecutionResult> {
    // AC-004 / security review F1: a plan the scanner or a provider already marked as failed
    // (e.g. a scanner `local-missing` error, or the core-metadata phase error for a
    // MatchingRules/DuplicateRule node) must never reach a command. This is a minimal,
    // fail-closed check scoped to this one entry point — it does not alter any other
    // success/failure semantics below.
    if (!plan.success || plan.errors.length > 0) {
      return {
        success: false,
        completedPhases: [],
        skippedPhases: [],
        errors: [...plan.errors],
        commands: [],
        blockedBeforeExecution: true,
      };
    }

    let lifecycle: LifecycleExecution | undefined;
    try {
      if (options.persist || options.resume || options.stateFile)
        lifecycle = await LifecycleExecution.open(plan, options, this.lifecycleDependencies);
    } catch (error) {
      return {
        success: false,
        completedPhases: [],
        skippedPhases: [],
        commands: [],
        blockedBeforeExecution: true,
        errors: [error instanceof Error ? error.message : 'Lifecycle state could not be opened.'],
      };
    }
    try {
      return await this.executePlan(plan, lifecycle);
    } finally {
      await lifecycle?.close();
    }
  }

  private async executePlan(
    plan: SpecialDeploymentPlan,
    lifecycle?: LifecycleExecution
  ): Promise<SpecialDeploymentExecutionResult> {
    const publishedVersions = new Map<string, string>();

    const result: SpecialDeploymentExecutionResult = {
      success: true,
      completedPhases: [],
      skippedPhases: [],
      errors: [],
      commands: [],
    };

    for (const [phaseIndex, phase] of plan.phases.entries()) {
      if (phase.skipped) {
        result.skippedPhases.push(phase.kind);
        continue;
      }

      for (const [commandIndex, command] of phase.commands.entries()) {
        const key = `${phaseIndex}:${commandIndex}`;
        const commandResult: SpecialDeploymentCommandResult = lifecycle?.isRecovered(key)
          ? {
              phaseKind: phase.kind,
              phaseLabel: phase.label,
              command,
              success: true,
              stdout: '',
              stderr: '',
              resumed: true,
            }
          : await this.runPhaseCommand({ command, phase, plan, publishedVersions, lifecycle, key });
        this.capturePublishedVersion(commandResult, publishedVersions, lifecycle?.recoveredVersion(key));
        result.publishedVersions = [...publishedVersions].map(([agent, version]) => ({ agent, version }));
        if (commandResult.resumed) result.resumedCommands = (result.resumedCommands ?? 0) + 1;
        result.commands.push(commandResult);

        if (!commandResult.success) {
          result.success = false;
          result.failedPhase = phase.kind;
          result.exitCode = commandResult.exitCode;
          result.skippedPhases.push(...plan.phases.slice(plan.phases.indexOf(phase) + 1).map((next) => next.kind));
          result.errors.push(
            `${phase.label} failed with exit code ${commandResult.exitCode ?? 'unknown'}: ${
              commandResult.stderr || commandResult.stdout || 'No command output captured.'
            }`
          );
          return result;
        }
      }

      result.completedPhases.push(phase.kind);
    }

    return result;
  }

  private async runPhaseCommand(input: {
    command: SpecialDeploymentCommand;
    phase: SpecialDeploymentPhase;
    plan: SpecialDeploymentPlan;
    publishedVersions: ReadonlyMap<string, string>;
    lifecycle?: LifecycleExecution;
    key: string;
  }): Promise<SpecialDeploymentCommandResult> {
    const { command, phase, plan, publishedVersions, lifecycle, key } = input;
    try {
      const workspace = await this.forceIgnoreStagingService.prepare({ projectRoot: plan.projectRoot });
      try {
        let prepared = await prepareCommand(
          command,
          phase,
          { ...plan, projectRoot: workspace.projectRoot },
          publishedVersions
        );
        if (lifecycle) prepared = await lifecycle.prepare(prepared);
        await lifecycle?.started(key);
        const result = await this.executeCommand(prepared, phase.kind, phase.label, workspace.projectRoot);
        await lifecycle?.record(key, result);
        return result;
      } finally {
        await workspace.cleanup();
      }
    } catch (error) {
      return buildFailedCommandResult(command, phase.kind, phase.label, error);
    }
  }

  private async executeCommand(
    command: SpecialDeploymentCommand,
    phaseKind: string,
    phaseLabel: string,
    cwd: string
  ): Promise<SpecialDeploymentCommandResult> {
    try {
      const { stdout, stderr } = await this.runCommand(command, cwd);
      return {
        phaseKind,
        phaseLabel,
        command,
        success: true,
        stdout,
        stderr,
      };
    } catch (error) {
      const failure = toExecFileFailure(error);
      return {
        phaseKind,
        phaseLabel,
        command,
        success: false,
        stdout: failure.stdout ?? '',
        stderr: failure.stderr ?? failure.message ?? String(error),
        exitCode: typeof failure.code === 'number' ? failure.code : undefined,
      };
    }
  }

  private capturePublishedVersion(
    commandResult: SpecialDeploymentCommandResult,
    publishedVersions: Map<string, string>,
    recoveredVersion?: string
  ): void {
    if (!commandResult.success || commandResult.phaseKind !== 'agentforce-publish') {
      return;
    }

    const nameArgIndex = commandResult.command.args.findIndex((arg) => arg === '-n');
    const agentName = nameArgIndex >= 0 ? commandResult.command.args[nameArgIndex + 1] : undefined;
    const version = recoveredVersion ?? findPublishedVersion(commandResult.stdout);
    if (agentName && version) {
      publishedVersions.set(agentName, version);
    }
  }
}

async function defaultCommandRunner(
  command: SpecialDeploymentCommand,
  cwd: string
): Promise<{ stdout: string; stderr: string }> {
  return execFileAsync(command.tool, command.args, { cwd });
}

function buildFailedCommandResult(
  command: SpecialDeploymentCommand,
  phaseKind: string,
  phaseLabel: string,
  error: unknown
): SpecialDeploymentCommandResult {
  const failure = toExecFileFailure(error);
  return {
    phaseKind,
    phaseLabel,
    command,
    success: false,
    stdout: failure.stdout ?? '',
    stderr: failure.stderr ?? failure.message ?? String(error),
    exitCode: typeof failure.code === 'number' ? failure.code : undefined,
  };
}

function toExecFileFailure(error: unknown): ExecFileFailure {
  if (error && typeof error === 'object') {
    return error as ExecFileFailure;
  }
  return { message: String(error) };
}
