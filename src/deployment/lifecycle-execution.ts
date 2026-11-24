import * as path from 'node:path';
import { Org } from '@salesforce/core';
import { LifecycleStateStore } from './lifecycle-state-store.js';
import type { LifecycleStateSession } from './lifecycle-state-types.js';
import { buildLifecycleContext } from './lifecycle-plan-fingerprint.js';
import type {
  SpecialDeploymentCommand,
  SpecialDeploymentPhase,
  SpecialDeploymentPlan,
} from './special-deployment-plan.js';
import type { SpecialDeploymentCommandResult } from './special-deployment-executor.js';
import { findConfirmedPublishedVersion } from './published-agent-version.js';
import { normalizeLifecycleOrgId } from './lifecycle-org-id.js';

export type LifecycleExecutionOptions = { persist?: boolean; resume?: boolean; stateFile?: string };
export type LifecycleTargetIdentity = { orgId: string; username: string };
export type LifecycleExecutionDependencies = {
  resolveTarget?: (target: string, apiVersion: string) => Promise<LifecycleTargetIdentity>;
  store?: Pick<LifecycleStateStore, 'open'>;
};

/** Owns receipt policy; subprocess execution remains in the executor. */
export class LifecycleExecution {
  private constructor(
    private readonly session: LifecycleStateSession,
    private readonly plan: SpecialDeploymentPlan,
    private readonly identity: LifecycleTargetIdentity,
    private readonly resolveTarget: NonNullable<LifecycleExecutionDependencies['resolveTarget']>
  ) {}

  public static async open(
    plan: SpecialDeploymentPlan,
    options: LifecycleExecutionOptions,
    dependencies: LifecycleExecutionDependencies
  ): Promise<LifecycleExecution> {
    if (plan.dryRun) throw new Error('Lifecycle persistence requires --no-dry-run.');
    if (!plan.targetOrg) throw new Error('Lifecycle persistence requires an explicit --target-org.');
    if (plan.phases.some((phase) => !phase.skipped && phase.commands.some((command) => command.tool !== 'sf')))
      throw new Error('Persistent lifecycle execution currently supports Salesforce CLI commands only.');
    if (
      !plan.autoActivate &&
      plan.phases.some((phase) => phase.kind === 'agentforce-activate' && !phase.skipped && phase.commands.length > 0)
    )
      throw new Error('Agentforce activation requires explicit --auto-activate.');
    const resolveTarget = dependencies.resolveTarget ?? resolveIdentity;
    const resolved = await resolveTarget(plan.targetOrg, plan.apiVersion);
    const identity = { ...resolved, orgId: normalizeLifecycleOrgId(resolved.orgId) };
    const context = await buildLifecycleContext(plan, identity.orgId);
    const session = await (dependencies.store ?? new LifecycleStateStore()).open({
      filePath:
        options.stateFile ?? path.join(context.projectRoot, '.smart-deployment', 'ci-publish', 'lifecycle.jsonl'),
      context,
      resume: options.resume === true,
    });
    const lifecycle = new LifecycleExecution(session, plan, identity, resolveTarget);
    try {
      lifecycle.validateReceipts();
      return lifecycle;
    } catch (error) {
      await session.close();
      throw error;
    }
  }

  public recoveredVersion(key: string): string | undefined {
    return this.session.receipts.get(key)?.publishedVersion;
  }

  public isRecovered(key: string): boolean {
    return this.session.receipts.get(key)?.status === 'succeeded';
  }

  public async prepare(command: SpecialDeploymentCommand): Promise<SpecialDeploymentCommand> {
    const current = await this.resolveTarget(this.identity.username, this.plan.apiVersion);
    if (normalizeLifecycleOrgId(current.orgId) !== this.identity.orgId || current.username !== this.identity.username)
      throw new Error('Target org identity changed; lifecycle execution stopped.');
    const context = await buildLifecycleContext(this.plan, this.identity.orgId);
    if (context.planFingerprint !== this.session.context.planFingerprint)
      throw new Error('Source or plan changed during lifecycle execution; rebuild the plan before proceeding.');
    if (command.tool !== 'sf')
      throw new Error('Persistent lifecycle execution currently supports Salesforce CLI commands only.');
    const args = command.args.map((arg, index) => {
      if (index > 0 && ['--target-org', '-o'].includes(command.args[index - 1])) return this.identity.username;
      if (/^(?:--target-org|-o)=/u.test(arg)) return `${arg.slice(0, arg.indexOf('='))}=${this.identity.username}`;
      return arg;
    });
    if (['--target-org', '-o'].includes(args.at(-1) ?? '')) throw new Error('Target org argument is incomplete.');
    if (!args.some((arg) => /^(?:--target-org|-o)(?:=|$)/u.test(arg)))
      args.push('--target-org', this.identity.username);
    return { ...command, args };
  }

  public async started(key: string): Promise<void> {
    await this.session.started(key);
  }

  public async record(key: string, result: SpecialDeploymentCommandResult): Promise<void> {
    if (!result.success) {
      // A failed publish can still have taken effect remotely. Never replay it automatically.
      // Only explicit activation of the same recorded version is eligible for retry.
      if (
        result.phaseKind === 'agentforce-activate' &&
        typeof result.exitCode === 'number' &&
        Number.isInteger(result.exitCode) &&
        result.exitCode > 0
      )
        await this.session.failed(key);
      return;
    }
    const version =
      result.phaseKind === 'agentforce-publish' ? findConfirmedPublishedVersion(result.stdout) : undefined;
    if (result.phaseKind === 'agentforce-publish' && (!version || !/^[1-9]\d*$/u.test(version)))
      throw new Error(
        'Publish returned no valid version receipt. Reconcile the remote outcome before resuming; do not republish automatically.'
      );
    await this.session.succeeded(key, version);
  }

  public async close(): Promise<void> {
    await this.session.close();
  }

  private validateReceipts(): void {
    const commands = new Map<string, { phase: SpecialDeploymentPhase; command: SpecialDeploymentCommand }>(
      this.plan.phases.flatMap((phase, p) =>
        phase.skipped ? [] : phase.commands.map((command, c) => [`${p}:${c}`, { phase, command }] as const)
      )
    );
    for (const [key, receipt] of this.session.receipts) {
      const planned = commands.get(key);
      if (!planned) throw new Error('Lifecycle receipt does not belong to this plan.');
      if (receipt.publishedVersion && planned.phase.kind !== 'agentforce-publish')
        throw new Error('Published version receipt belongs to a non-publish command.');
      if (receipt.status === 'failed' && planned.phase.kind !== 'agentforce-activate')
        throw new Error('Only activation of the recorded version can be retried automatically.');
      if (receipt.status === 'started')
        throw new Error(
          'Lifecycle contains an uncertain command outcome. Reconcile the target org before resuming; automatic replay is blocked.'
        );
      if (planned.phase.kind === 'agentforce-publish' && receipt.status === 'succeeded' && !receipt.publishedVersion)
        throw new Error('Published version receipt is missing; automatic replay is blocked.');
    }
    let hasIncompletePredecessor = false;
    for (const key of commands.keys()) {
      const receipt = this.session.receipts.get(key);
      if (receipt && hasIncompletePredecessor)
        throw new Error('Lifecycle receipts are out of plan order; automatic replay is blocked.');
      if (receipt?.status !== 'succeeded') hasIncompletePredecessor = true;
    }
  }
}

async function resolveIdentity(target: string, apiVersion: string): Promise<LifecycleTargetIdentity> {
  try {
    const org = await Org.create({ aliasOrUsername: target });
    const identity = await org.getConnection(apiVersion).identity();
    const username = org.getUsername();
    if (!username || !identity.organization_id) throw new Error('Identity unavailable');
    return { orgId: identity.organization_id, username };
  } catch {
    throw new Error('Cannot verify the target org identity. Authenticate the target before executing or resuming.');
  }
}
