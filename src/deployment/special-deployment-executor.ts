import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { SpecialDeploymentCommand, SpecialDeploymentPlan } from './special-deployment-plan.js';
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

  public constructor(dependencies: SpecialDeploymentCommandRunner | SpecialDeploymentPlanExecutorDependencies = {}) {
    const resolved = typeof dependencies === 'function' ? { runCommand: dependencies } : dependencies;
    this.runCommand = resolved.runCommand ?? defaultCommandRunner;
    this.forceIgnoreStagingService = resolved.forceIgnoreStagingService ?? new ForceIgnoreStagingService();
  }

  public async execute(plan: SpecialDeploymentPlan): Promise<SpecialDeploymentExecutionResult> {
    const publishedVersions = new Map<string, string>();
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

    const result: SpecialDeploymentExecutionResult = {
      success: true,
      completedPhases: [],
      skippedPhases: [],
      errors: [],
      commands: [],
    };

    for (const phase of plan.phases) {
      if (phase.skipped) {
        result.skippedPhases.push(phase.kind);
        continue;
      }

      for (const command of phase.commands) {
        const workspace = await this.forceIgnoreStagingService.prepare({ projectRoot: plan.projectRoot });
        let commandResult: SpecialDeploymentCommandResult;
        try {
          const stagedPlan = { ...plan, projectRoot: workspace.projectRoot };
          const preparedCommand = await prepareCommand(command, phase, stagedPlan, publishedVersions);
          commandResult = await this.executeCommand(preparedCommand, phase.kind, phase.label, workspace.projectRoot);
          this.capturePublishedVersion(commandResult, publishedVersions);
          result.publishedVersions = [...publishedVersions].map(([agent, version]) => ({ agent, version }));
          result.commands.push(commandResult);
        } catch (error) {
          commandResult = buildFailedCommandResult(command, phase.kind, phase.label, error);
          result.commands.push(commandResult);
        } finally {
          await workspace.cleanup();
        }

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
    publishedVersions: Map<string, string>
  ): void {
    if (!commandResult.success || commandResult.phaseKind !== 'agentforce-publish') {
      return;
    }

    const nameArgIndex = commandResult.command.args.findIndex((arg) => arg === '-n');
    const agentName = nameArgIndex >= 0 ? commandResult.command.args[nameArgIndex + 1] : undefined;
    const version = findPublishedVersion(commandResult.stdout);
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
