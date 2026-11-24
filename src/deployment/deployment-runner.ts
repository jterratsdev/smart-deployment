import type { DependencyGraph, NodeId } from '../types/dependency.js';
import type { MetadataComponent } from '../types/metadata.js';
import type { Wave } from '../waves/wave-builder.js';
import {
  createDeploymentPlanFingerprint,
  createSourceFingerprint,
  validateManualCheckpoints,
  type ManualCheckpoint,
  type ReachedManualCheckpoint,
} from '../types/manual-checkpoint.js';
import { DeploymentTracker } from './deployment-tracker.js';
import { SfCliIntegration } from './sf-cli-integration.js';
import { StateManager } from './state-manager.js';
import { TestPlanService } from './test-plan-service.js';
import { WaveManifestService } from './wave-manifest-service.js';
import { ForceIgnoreStagingService } from './forceignore-staging-service.js';
import type { TestExecutor } from './test-executor.js';
import type { DeploymentAIContext, DeploymentContextBuildOptions } from './deployment-context-service.js';
import { buildPersistedWaveGraphContext } from './wave-graph-state.js';
import { formatDeploymentDiagnostics } from './deployment-error-diagnostics.js';
import {
  sanitizeSatisfiedPostcondition,
  type OwdPostcondition,
  type PausedPostcondition,
  type SatisfiedPostcondition,
} from './deployment-postcondition.js';
import { PostconditionPoller } from './postcondition-poller.js';
import { SfCliOrgQuery } from './sf-cli-org-query.js';

export type DeploymentRunnerParams = {
  enforceComponentScope?: boolean;
  verifyReferences?: () => Promise<import('../types/reference-resolution.js').ReferenceResolutionReport | undefined>;
  referenceResolutions?: import('../types/reference-resolution.js').ReferenceResolutionReport;
  deploymentId: string;
  targetOrg: string;
  sourcePath?: string;
  orderedWaves: Wave[];
  dependencyGraph?: DependencyGraph;
  componentMap: ReadonlyMap<NodeId, MetadataComponent>;
  apiVersion?: string;
  skipTests: boolean;
  testClassPattern?: string;
  destructive: boolean;
  testExecutor: TestExecutor;
  tracker: DeploymentTracker;
  stateManager: StateManager;
  sfCli: SfCliIntegration;
  aiContext?: DeploymentAIContext;
  log: (message: string) => void;
  checkpoints?: ManualCheckpoint[];
  approvedCheckpointIds?: ReadonlySet<string>;
  startExecutionIndex?: number;
  planFingerprint?: string;
  contextOptions?: Omit<DeploymentContextBuildOptions, 'sourcePath'>;
  postconditions?: OwdPostcondition[];
  postconditionOptions?: { timeoutMs: number; initialDelayMs: number; maximumDelayMs: number };
  satisfiedPostconditions?: SatisfiedPostcondition[];
  pendingPostconditionId?: string;
};

export type DeploymentRunnerResult =
  | { kind: 'completed'; postconditions: SatisfiedPostcondition[] }
  | { kind: 'paused'; checkpoint: ReachedManualCheckpoint }
  | { kind: 'postcondition-paused'; postcondition: PausedPostcondition };

type DeploymentRunnerDependencies = {
  testPlanService?: TestPlanService;
  waveManifestService?: WaveManifestService;
  forceIgnoreStagingService?: ForceIgnoreStagingService;
  postconditionPoller?: PostconditionPoller;
};

export class DeploymentRunner {
  private readonly testPlanService: TestPlanService;
  private readonly waveManifestService: WaveManifestService;
  private readonly forceIgnoreStagingService: ForceIgnoreStagingService;
  private readonly postconditionPoller: PostconditionPoller;

  public constructor(dependencies: DeploymentRunnerDependencies = {}) {
    this.testPlanService = dependencies.testPlanService ?? new TestPlanService();
    this.waveManifestService = dependencies.waveManifestService ?? new WaveManifestService();
    this.forceIgnoreStagingService = dependencies.forceIgnoreStagingService ?? new ForceIgnoreStagingService();
    const query = new SfCliOrgQuery();
    this.postconditionPoller =
      dependencies.postconditionPoller ??
      new PostconditionPoller({
        query: (targetOrg, objectName): ReturnType<SfCliOrgQuery['getEntitySharingModels']> =>
          query.getEntitySharingModels(targetOrg, objectName),
      });
  }

  public async execute(params: DeploymentRunnerParams): Promise<DeploymentRunnerResult> {
    const {
      deploymentId,
      targetOrg,
      sourcePath,
      orderedWaves,
      dependencyGraph,
      componentMap,
      apiVersion,
      skipTests,
      destructive,
      testExecutor,
      tracker,
      stateManager,
      sfCli,
      aiContext,
      log,
    } = params;
    const checkpoints = params.checkpoints ?? [];
    const approvedCheckpointIds = params.approvedCheckpointIds ?? new Set<string>();
    const startExecutionIndex = params.startExecutionIndex ?? 0;
    validateManualCheckpoints(checkpoints, orderedWaves);
    if (startExecutionIndex < 0 || startExecutionIndex > orderedWaves.length) {
      throw new Error(`Invalid deployment start execution index: ${startExecutionIndex}`);
    }
    const planFingerprint =
      params.planFingerprint ??
      createDeploymentPlanFingerprint({
        waves: orderedWaves,
        checkpoints,
        destructive,
        skipTests,
        testClassPattern: params.testClassPattern,
        apiVersion,
        sourceFingerprint: await createSourceFingerprint(componentMap),
        postconditions: params.postconditions,
      });
    const completedWaveNumbers = orderedWaves.slice(0, startExecutionIndex).map((wave) => wave.number);
    let persistedDeploymentId = deploymentId;
    const satisfiedPostconditions = [...(params.satisfiedPostconditions ?? [])];
    const satisfiedPostconditionIds = new Set(satisfiedPostconditions.map((condition) => condition.id));

    if (params.pendingPostconditionId) {
      const pending = params.postconditions?.find((condition) => condition.id === params.pendingPostconditionId);
      if (!pending)
        throw new Error(`Persisted postcondition ${params.pendingPostconditionId} is missing from the plan.`);
      if (pending && !satisfiedPostconditionIds.has(pending.id)) {
        const paused = await this.checkPostcondition(
          pending,
          persistedDeploymentId,
          startExecutionIndex,
          completedWaveNumbers,
          params,
          planFingerprint,
          satisfiedPostconditions
        );
        if (paused.kind === 'postcondition-paused') return paused;
        satisfiedPostconditions.push(paused.postcondition);
        satisfiedPostconditionIds.add(paused.postcondition.id);
      }
    }

    for (let executionIndex = startExecutionIndex; executionIndex < orderedWaves.length; executionIndex += 1) {
      const wave = orderedWaves[executionIndex];
      const beforeCheckpoint = this.findCheckpoint(checkpoints, 'before', wave.number, approvedCheckpointIds);
      if (beforeCheckpoint) {
        return this.pauseAtCheckpoint({
          checkpoint: beforeCheckpoint,
          deploymentId: persistedDeploymentId,
          executionIndex,
          completedWaveNumbers,
          params,
          planFingerprint,
          satisfiedPostconditions,
        });
      }

      log(
        `\n🌊 ${destructive ? 'Deleting' : 'Deploying'} Wave ${wave.number}/${orderedWaves.length} (${
          wave.components.length
        } components)...`
      );
      const workspace = await this.forceIgnoreStagingService.prepare({
        projectRoot: sourcePath ?? process.cwd(),
        selectedComponents: params.enforceComponentScope
          ? wave.components.map((id) => {
              const component = componentMap.get(id);
              if (!component) throw new Error(`Wave references unknown scoped component: ${id}`);
              return component;
            })
          : undefined,
      });

      try {
        const destructiveManifest = destructive
          ? await this.waveManifestService.generateDestructiveManifest({
              baseDir: workspace.projectRoot,
              waveNumber: wave.number,
              components: wave.components,
              componentMap,
              apiVersion,
            })
          : undefined;
        const manifestPath =
          destructiveManifest?.packagePath ??
          (await this.waveManifestService.generateManifest({
            baseDir: workspace.projectRoot,
            waveNumber: wave.number,
            components: wave.components,
            componentMap,
            apiVersion,
          }));
        const destructiveChangesPath = destructiveManifest?.destructiveChangesPath;
        const testPlan = this.testPlanService.resolveTestPlan(wave, destructive || skipTests, testExecutor);

        await this.verifyReferenceEvidence(params);
        tracker.startTracking(deploymentId, wave.number, orderedWaves.length);
        const result = await sfCli.deploy({
          manifestPath,
          targetOrg,
          workingDirectory: workspace.projectRoot,
          testLevel: testPlan.testLevel,
          tests: testPlan.testLevel === 'RunSpecifiedTests' ? testPlan.tests : undefined,
          destructiveChangesPath,
          destructiveChangesTiming: 'post',
        });
        tracker.updateProgress(deploymentId, result);
        persistedDeploymentId = result.deploymentId ?? persistedDeploymentId;

        if (!result.success) {
          const diagnostics = result.diagnostics ?? [];
          const formattedDiagnostics = formatDeploymentDiagnostics(diagnostics);
          const failureMessage = formattedDiagnostics ? `${result.output}\n\n${formattedDiagnostics}` : result.output;
          await stateManager.saveState({
            deploymentId: persistedDeploymentId,
            targetOrg,
            timestamp: new Date().toISOString(),
            totalWaves: orderedWaves.length,
            completedWaves: [...completedWaveNumbers],
            currentWave: wave.number,
            status: 'failed',
            failedWave: {
              waveNumber: wave.number,
              error: failureMessage,
              timestamp: new Date().toISOString(),
            },
            metadata: {
              lastKnownStatus: result.status,
              testsRun: result.testsRun,
              testFailures: result.testFailures,
              testLevel: testPlan.testLevel,
              destructive,
              diagnostics,
              waveGraphContext: buildPersistedWaveGraphContext(orderedWaves, dependencyGraph),
              ...this.buildAIMetadata(aiContext),
            },
            approvedCheckpointIds: [...approvedCheckpointIds],
            satisfiedPostconditions,
            execution: this.buildExecutionState(params, planFingerprint, executionIndex),
          });
          throw new Error(`Wave ${wave.number} failed: ${failureMessage}`);
        }

        await stateManager.saveState({
          deploymentId: persistedDeploymentId,
          targetOrg,
          timestamp: new Date().toISOString(),
          totalWaves: orderedWaves.length,
          completedWaves: [...completedWaveNumbers, wave.number],
          currentWave: wave.number,
          status: 'running',
          metadata: {
            lastKnownStatus: result.status,
            testsRun: result.testsRun,
            testFailures: result.testFailures,
            testLevel: testPlan.testLevel,
            destructive,
            waveGraphContext: buildPersistedWaveGraphContext(orderedWaves, dependencyGraph),
            ...this.buildAIMetadata(aiContext),
          },
          approvedCheckpointIds: [...approvedCheckpointIds],
          satisfiedPostconditions,
          execution: this.buildExecutionState(params, planFingerprint, executionIndex + 1),
        });

        log(`✅ Wave ${wave.number} ${destructive ? 'deleted' : 'deployed'} successfully`);
      } finally {
        await workspace.cleanup();
      }
      completedWaveNumbers.push(wave.number);

      const postcondition = params.postconditions?.find((condition) => condition.afterWaveNumber === wave.number);
      if (postcondition && !satisfiedPostconditionIds.has(postcondition.id)) {
        const paused = await this.checkPostcondition(
          postcondition,
          persistedDeploymentId,
          executionIndex + 1,
          completedWaveNumbers,
          params,
          planFingerprint,
          satisfiedPostconditions
        );
        if (paused.kind === 'postcondition-paused') return paused;
        satisfiedPostconditions.push(paused.postcondition);
        satisfiedPostconditionIds.add(paused.postcondition.id);
      }

      const afterCheckpoint = this.findCheckpoint(checkpoints, 'after', wave.number, approvedCheckpointIds);
      if (afterCheckpoint) {
        return this.pauseAtCheckpoint({
          checkpoint: afterCheckpoint,
          deploymentId: persistedDeploymentId,
          executionIndex: executionIndex + 1,
          completedWaveNumbers,
          params,
          planFingerprint,
          satisfiedPostconditions,
        });
      }
    }

    await stateManager.clearState();
    log(`\n✅ All waves ${params.destructive ? 'deleted' : 'deployed'} successfully!`);
    return { kind: 'completed', postconditions: satisfiedPostconditions };
  }

  private findCheckpoint(
    checkpoints: readonly ManualCheckpoint[],
    phase: ManualCheckpoint['phase'],
    waveNumber: number,
    approvedCheckpointIds: ReadonlySet<string>
  ): ManualCheckpoint | undefined {
    return checkpoints.find(
      (checkpoint) =>
        checkpoint.phase === phase && checkpoint.waveNumber === waveNumber && !approvedCheckpointIds.has(checkpoint.id)
    );
  }

  private async checkPostcondition(
    postcondition: OwdPostcondition,
    deploymentId: string,
    nextExecutionIndex: number,
    completedWaveNumbers: number[],
    params: DeploymentRunnerParams,
    planFingerprint: string,
    satisfiedPostconditions: readonly SatisfiedPostcondition[]
  ): Promise<
    | Extract<DeploymentRunnerResult, { kind: 'postcondition-paused' }>
    | { kind: 'postcondition-satisfied'; postcondition: SatisfiedPostcondition }
  > {
    const pollResult = await this.postconditionPoller.wait(
      params.targetOrg,
      postcondition,
      params.postconditionOptions ?? { timeoutMs: 120_000, initialDelayMs: 1000, maximumDelayMs: 10_000 }
    );
    if (pollResult.kind === 'satisfied') {
      return {
        kind: 'postcondition-satisfied',
        postcondition: sanitizeSatisfiedPostcondition({
          ...postcondition,
          status: 'satisfied',
          observedInternalSharingModel: pollResult.observation.internalSharingModel,
          observedExternalSharingModel: pollResult.observation.externalSharingModel,
          attempts: pollResult.attempts,
          waitedMs: pollResult.waitedMs,
          resumedPhase: params.orderedWaves[nextExecutionIndex]?.number ?? nextExecutionIndex + 1,
        }),
      };
    }

    const pausedPostcondition: PausedPostcondition = {
      ...pollResult.postcondition,
      resumedPhase: params.orderedWaves[nextExecutionIndex]?.number ?? nextExecutionIndex + 1,
    };

    await params.stateManager.saveState({
      deploymentId,
      targetOrg: params.targetOrg,
      timestamp: pausedPostcondition.pausedAt,
      totalWaves: params.orderedWaves.length,
      completedWaves: [...completedWaveNumbers],
      currentWave: params.orderedWaves[nextExecutionIndex]?.number ?? postcondition.afterWaveNumber,
      status: 'paused',
      pausedPostcondition,
      satisfiedPostconditions: [...satisfiedPostconditions],
      approvedCheckpointIds: [...(params.approvedCheckpointIds ?? new Set<string>())],
      execution: this.buildExecutionState(params, planFingerprint, nextExecutionIndex),
      metadata: {
        lastKnownStatus: 'PostconditionPaused',
        destructive: params.destructive,
        waveGraphContext: buildPersistedWaveGraphContext(params.orderedWaves, params.dependencyGraph),
        ...this.buildAIMetadata(params.aiContext),
      },
    });
    params.log(`Deployment paused waiting for internal sharing model on ${postcondition.objectName}.`);
    return { kind: 'postcondition-paused', postcondition: pausedPostcondition };
  }

  private async pauseAtCheckpoint(options: {
    checkpoint: ManualCheckpoint;
    deploymentId: string;
    executionIndex: number;
    completedWaveNumbers: number[];
    params: DeploymentRunnerParams;
    planFingerprint: string;
    satisfiedPostconditions: readonly SatisfiedPostcondition[];
  }): Promise<DeploymentRunnerResult> {
    const reachedAt = new Date().toISOString();
    const reachedCheckpoint: ReachedManualCheckpoint = {
      ...options.checkpoint,
      deploymentId: options.deploymentId,
      executionIndex: options.executionIndex,
      totalExecutionWaves: options.params.orderedWaves.length,
      reachedAt,
      planFingerprint: options.planFingerprint,
    };
    const nextWave = options.params.orderedWaves[options.executionIndex];
    await options.params.stateManager.saveState({
      deploymentId: options.deploymentId,
      targetOrg: options.params.targetOrg,
      timestamp: reachedAt,
      totalWaves: options.params.orderedWaves.length,
      completedWaves: [...options.completedWaveNumbers],
      currentWave: nextWave?.number ?? options.checkpoint.waveNumber,
      status: 'paused',
      pausedCheckpoint: reachedCheckpoint,
      satisfiedPostconditions: [...options.satisfiedPostconditions],
      approvedCheckpointIds: [...(options.params.approvedCheckpointIds ?? new Set<string>())],
      execution: {
        sourcePath: options.params.sourcePath ?? process.cwd(),
        orderedWaveNumbers: options.params.orderedWaves.map((wave) => wave.number),
        nextExecutionIndex: options.executionIndex,
        destructive: options.params.destructive,
        skipTests: options.params.skipTests,
        testClassPattern: options.params.testClassPattern,
        apiVersion: options.params.apiVersion,
        planFingerprint: options.planFingerprint,
        checkpoints: options.params.checkpoints ?? [],
        postconditions: options.params.postconditions ?? [],
        postconditionOptions: options.params.postconditionOptions,
        contextOptions: options.params.contextOptions,
        referenceResolutions: options.params.referenceResolutions,
      },
      metadata: {
        lastKnownStatus: 'Paused',
        destructive: options.params.destructive,
        waveGraphContext: buildPersistedWaveGraphContext(options.params.orderedWaves, options.params.dependencyGraph),
        ...this.buildAIMetadata(options.params.aiContext),
      },
    });
    options.params.log(`⏸ Deployment paused at checkpoint ${options.checkpoint.id}.`);
    return { kind: 'paused', checkpoint: reachedCheckpoint };
  }

  private async verifyReferenceEvidence(params: DeploymentRunnerParams): Promise<void> {
    await params.verifyReferences?.();
  }

  private buildExecutionState(
    params: DeploymentRunnerParams,
    planFingerprint: string,
    nextExecutionIndex: number
  ): NonNullable<import('./state-manager.js').DeploymentState['execution']> {
    return {
      sourcePath: params.sourcePath ?? process.cwd(),
      orderedWaveNumbers: params.orderedWaves.map((wave) => wave.number),
      nextExecutionIndex,
      destructive: params.destructive,
      skipTests: params.skipTests,
      testClassPattern: params.testClassPattern,
      apiVersion: params.apiVersion,
      planFingerprint,
      checkpoints: params.checkpoints ?? [],
      postconditions: params.postconditions ?? [],
      postconditionOptions: params.postconditionOptions,
      contextOptions: params.contextOptions,
      referenceResolutions: params.referenceResolutions,
    };
  }

  private buildAIMetadata(aiContext?: DeploymentAIContext): Record<string, unknown> {
    if (aiContext === undefined) {
      return {};
    }

    return {
      aiProvider: aiContext.provider,
      aiModel: aiContext.model,
      aiFallback: aiContext.fallback,
      aiAdjustments: aiContext.aiAdjustments,
      aiUnknownTypes: aiContext.unknownTypes,
      aiInferenceFallback: aiContext.inferenceFallback,
      aiInferredDependencies: aiContext.inferredDependencies,
    };
  }
}
