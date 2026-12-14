import {
  createDeploymentPlanFingerprint,
  createSourceFingerprint,
  type ManualCheckpoint,
  type ReachedManualCheckpoint,
} from '../types/manual-checkpoint.js';
import { addWaveActionCheckpoints } from '../waves/wave-action-planner.js';
import { getExecutionGraph } from '../dependencies/reference-resolution.js';
import type { ReferenceResolutionProvider } from '../types/reference-resolution.js';
import {
  assertExecutableWaves,
  assertRemediationEvidenceScope,
  prepareExecutionRemediation,
} from './deployment-plan-guard.js';
import { CycleRemediationRunner } from './cycle-remediation-runner.js';
import { DeploymentContext } from './deployment-context-service.js';
import { DeploymentRunner } from './deployment-runner.js';
import {
  DynamicQueryTargetValidator,
  type DynamicQueryTargetValidationResult,
} from './dynamic-query-target-validator.js';
import { DeploymentTracker } from './deployment-tracker.js';
import { SfCliIntegration } from './sf-cli-integration.js';
import { SfCliMetadataLookup } from './sf-cli-metadata-lookup.js';
import { StateManager } from './state-manager.js';
import { TestPlanService } from './test-plan-service.js';
import { OwdBarrierPlanner } from './owd-barrier-planner.js';
import { SfCliOrgQuery } from './sf-cli-org-query.js';
import type { OwdPostcondition } from './deployment-postcondition.js';
import { refreshReferenceEvidence } from './reference-evidence-preflight.js';
import { createReferenceEvidenceWaveCheck } from './reference-evidence-wave-check.js';
import {
  prepareNativePageExecution,
  selectPageReferenceProvider,
  withNativePageSourceCheck,
} from './native-page-execution-context.js';
import type { NativePageReferenceProvider } from './native-page-reference-provider.js';

export type StartExecutionOptions = {
  /** In-memory collaborator from resume preflight; never persisted as evidence. */
  nativePageProvider?: NativePageReferenceProvider;
  dryRun: boolean;
  verifyReferences?: boolean;
  validateOnly: boolean;
  allowCycleRemediation: boolean;
  skipTests: boolean;
  testClassPattern?: string;
  destructive?: boolean;
  targetOrg?: string;
  sourcePath?: string;
  deploymentContext: DeploymentContext;
  log: (message: string) => void;
  checkpoints?: ManualCheckpoint[];
  approvedCheckpointIds?: ReadonlySet<string>;
  startExecutionIndex?: number;
  deploymentId?: string;
  planFingerprint?: string;
  contextOptions?: Omit<import('./deployment-context-service.js').DeploymentContextBuildOptions, 'sourcePath'>;
  postconditions?: OwdPostcondition[];
  satisfiedPostconditions?: Array<import('./deployment-postcondition.js').SatisfiedPostcondition>;
  pendingPostconditionId?: string;
  postconditionOptions?: { timeoutMs: number; initialDelayMs: number; maximumDelayMs: number };
};

export type StartExecutionResult =
  | { kind: 'skipped'; reason: 'dry-run' | 'validate-only' }
  | { kind: 'completed'; postconditions: Array<import('./deployment-postcondition.js').SatisfiedPostcondition> }
  | { kind: 'paused'; checkpoint: ReachedManualCheckpoint }
  | { kind: 'postcondition-paused'; postcondition: import('./deployment-postcondition.js').PausedPostcondition }
  | { kind: 'precondition-blocked'; postcondition: import('./deployment-postcondition.js').PausedPostcondition };

type StartExecutionServiceDependencies = {
  prepareNativePages?: typeof prepareNativePageExecution;
  referenceProvider?: ReferenceResolutionProvider;
  testPlanService?: TestPlanService;
  cycleRemediationRunner?: CycleRemediationRunner;
  deploymentRunner?: DeploymentRunner;
  dynamicQueryTargetValidator?: DynamicQueryTargetValidator;
  createSfCli?: () => SfCliIntegration;
  createStateManager?: (baseDir?: string) => StateManager;
  createTracker?: () => DeploymentTracker;
  createDeploymentId?: () => string;
  owdBarrierPlanner?: OwdBarrierPlanner;
};

export class StartExecutionService {
  private readonly prepareNativePages: typeof prepareNativePageExecution;
  private readonly referenceProvider?: ReferenceResolutionProvider;
  private readonly testPlanService: TestPlanService;
  private readonly cycleRemediationRunner: CycleRemediationRunner;
  private readonly deploymentRunner: DeploymentRunner;
  private readonly dynamicQueryTargetValidator: DynamicQueryTargetValidator;
  private readonly createSfCli: NonNullable<StartExecutionServiceDependencies['createSfCli']>;
  private readonly createStateManager: NonNullable<StartExecutionServiceDependencies['createStateManager']>;
  private readonly createTracker: NonNullable<StartExecutionServiceDependencies['createTracker']>;
  private readonly createDeploymentId: NonNullable<StartExecutionServiceDependencies['createDeploymentId']>;
  private readonly owdBarrierPlanner: OwdBarrierPlanner;

  public constructor(dependencies: StartExecutionServiceDependencies = {}) {
    this.prepareNativePages = dependencies.prepareNativePages ?? prepareNativePageExecution;
    this.referenceProvider = dependencies.referenceProvider;
    this.testPlanService = dependencies.testPlanService ?? new TestPlanService();
    this.cycleRemediationRunner = dependencies.cycleRemediationRunner ?? new CycleRemediationRunner();
    this.deploymentRunner = dependencies.deploymentRunner ?? new DeploymentRunner();
    this.dynamicQueryTargetValidator =
      dependencies.dynamicQueryTargetValidator ?? new DynamicQueryTargetValidator(new SfCliMetadataLookup());
    this.createSfCli = dependencies.createSfCli ?? ((): SfCliIntegration => new SfCliIntegration());
    this.createStateManager =
      dependencies.createStateManager ??
      ((baseDir?: string): StateManager => new StateManager({ baseDir: baseDir ?? process.cwd() }));
    this.createTracker = dependencies.createTracker ?? ((): DeploymentTracker => new DeploymentTracker());
    this.createDeploymentId = dependencies.createDeploymentId ?? ((): string => `deployment-${Date.now()}`);
    const orgQuery = new SfCliOrgQuery();
    this.owdBarrierPlanner =
      dependencies.owdBarrierPlanner ??
      new OwdBarrierPlanner({
        query: (targetOrg, objectName): ReturnType<SfCliOrgQuery['getEntitySharingModels']> =>
          orgQuery.getEntitySharingModels(targetOrg, objectName),
      });
  }

  public async execute(options: StartExecutionOptions): Promise<StartExecutionResult> {
    if (options.verifyReferences) {
      if (!options.dryRun || !options.targetOrg || options.destructive || options.validateOnly)
        throw new Error('--verify-references requires a non-destructive dry-run with a target org.');
      await this.prepareNativePages(options, this.referenceProvider);
    }
    if (options.dryRun) {
      return { kind: 'skipped', reason: 'dry-run' };
    }

    if (options.validateOnly) {
      return { kind: 'skipped', reason: 'validate-only' };
    }

    const nativePages = await this.prepareNativePages(options, this.referenceProvider);
    const referenceProvider = selectPageReferenceProvider(nativePages, this.referenceProvider);
    const { scanResult, orderedWaves, aiContext } = options.deploymentContext;
    const executionGraph = await this.prepareDependencyExecution(options, referenceProvider);
    const destructive = options.destructive === true;
    let executionWaves = destructive ? [...orderedWaves].reverse() : orderedWaves;
    const testExecutor = this.testPlanService.createExecutor(scanResult.components, options.testClassPattern);
    const remediationPlan = prepareExecutionRemediation({
      graph: executionGraph,
      edges: scanResult.dependencyResult.edges,
      components: scanResult.dependencyResult.components,
      waves: orderedWaves,
      destructive,
      allowCycleRemediation: options.allowCycleRemediation,
      log: options.log,
    });
    assertRemediationEvidenceScope(remediationPlan, scanResult.dependencyResult.referenceResolutions);
    if (options.deploymentContext.commitScope?.enabled && remediationPlan && remediationPlan.cycles.length > 0) {
      throw new Error(
        'Cycle source remediation is not supported with a deployment scope. Resolve the cycle before deploying.'
      );
    }

    const sfCli = this.createSfCli();
    const stateManager = this.createStateManager(options.sourcePath);
    const tracker = this.createTracker();
    const deploymentId = options.deploymentId ?? this.createDeploymentId();

    if (!options.targetOrg) {
      throw new Error('The --target-org flag is required for real deployments.');
    }

    let postconditions = options.postconditions ?? [];
    let checkpoints = options.checkpoints ?? [];
    if (!destructive) {
      const barrierPlan = options.postconditions
        ? this.owdBarrierPlanner.restorePlan(
            executionWaves,
            scanResult.dependencyResult.components,
            postconditions,
            checkpoints,
            executionGraph
          )
        : await this.owdBarrierPlanner.createPlan(
            executionWaves,
            scanResult.dependencyResult.components,
            options.targetOrg,
            checkpoints,
            executionGraph
          );
      executionWaves = barrierPlan.waves;
      assertExecutableWaves(executionWaves, executionGraph, remediationPlan, scanResult.dependencyResult.edges);
      postconditions = barrierPlan.postconditions;
      checkpoints = barrierPlan.checkpoints;
      checkpoints = addWaveActionCheckpoints(executionWaves, checkpoints);
      for (const transition of barrierPlan.transitions) {
        if (
          transition.sharingModel?.changed ||
          transition.externalSharingModel?.changed ||
          transition.observationError
        ) {
          options.log(
            `OWD transition ${transition.objectName}: internal=${
              transition.sharingModel?.observed ?? 'unavailable'
            } -> ${transition.sharingModel?.source ?? 'unchanged'}, external=${
              transition.externalSharingModel?.observed ?? 'unavailable'
            } -> ${transition.externalSharingModel?.source ?? 'unchanged'}`
          );
        }
      }
      if (barrierPlan.blockedPostconditions.length > 0) {
        const postcondition = barrierPlan.blockedPostconditions[0];
        const planFingerprint = createDeploymentPlanFingerprint({
          waves: executionWaves,
          checkpoints,
          destructive,
          skipTests: options.skipTests,
          testClassPattern: options.testClassPattern,
          apiVersion: scanResult.apiVersion,
          sourceFingerprint: await createSourceFingerprint(scanResult.dependencyResult.components),
          postconditions: [postcondition],
        });
        await stateManager.saveState({
          deploymentId,
          targetOrg: options.targetOrg,
          timestamp: postcondition.pausedAt,
          totalWaves: executionWaves.length,
          completedWaves: [],
          currentWave: executionWaves[0]?.number ?? 0,
          status: 'paused',
          pausedPostcondition: postcondition,
          satisfiedPostconditions: options.satisfiedPostconditions ?? [],
          approvedCheckpointIds: [...(options.approvedCheckpointIds ?? [])],
          execution: {
            sourcePath: options.sourcePath ?? process.cwd(),
            orderedWaveNumbers: executionWaves.map((wave) => wave.number),
            nextExecutionIndex: 0,
            destructive,
            skipTests: options.skipTests,
            testClassPattern: options.testClassPattern,
            apiVersion: scanResult.apiVersion,
            planFingerprint,
            checkpoints,
            postconditions: [postcondition],
            postconditionOptions: options.postconditionOptions,
            contextOptions: options.contextOptions,
            referenceResolutions: scanResult.dependencyResult.referenceResolutions,
          },
          metadata: { lastKnownStatus: 'PreconditionBlocked', destructive },
        });
        options.log(
          `Deployment blocked before mutation: ${postcondition.objectName} sharing-model observation is unavailable (${
            postcondition.observationError?.category ?? 'query'
          }).`
        );
        return { kind: 'precondition-blocked', postcondition };
      }
    }

    if (remediationPlan && remediationPlan.cycles.length > 0) {
      if ((options.checkpoints?.length ?? 0) > 0) {
        throw new Error('Manual wave checkpoints are not supported during cycle remediation deployments.');
      }
      await this.cycleRemediationRunner.execute({
        deploymentId,
        targetOrg: options.targetOrg,
        sourcePath: options.sourcePath,
        stateManager,
        tracker,
        plan: remediationPlan,
        sfCli,
        skipTests: options.skipTests,
        testClassPattern: options.testClassPattern,
        componentMap: scanResult.dependencyResult.components,
        apiVersion: scanResult.apiVersion,
        log: options.log,
      });

      return { kind: 'completed', postconditions: [] };
    }

    const result = await this.deploymentRunner.execute({
      enforceComponentScope: options.deploymentContext.commitScope?.enabled === true,
      deploymentId,
      targetOrg: options.targetOrg,
      sourcePath: options.sourcePath,
      orderedWaves: executionWaves,
      dependencyGraph: executionGraph,
      referenceResolutions: scanResult.dependencyResult.referenceResolutions,
      verifyReferences: withNativePageSourceCheck(
        nativePages,
        createReferenceEvidenceWaveCheck({
          analysis: scanResult.dependencyResult,
          waves: executionWaves,
          targetOrg: options.targetOrg,
          apiVersion: scanResult.apiVersion ?? '67.0',
          provider: referenceProvider,
        })
      ),
      componentMap: scanResult.dependencyResult.components,
      apiVersion: scanResult.apiVersion,
      skipTests: options.skipTests,
      testClassPattern: options.testClassPattern,
      destructive,
      testExecutor,
      tracker,
      stateManager,
      sfCli,
      aiContext,
      log: options.log,
      checkpoints,
      approvedCheckpointIds: options.approvedCheckpointIds,
      startExecutionIndex: options.startExecutionIndex,
      planFingerprint: options.planFingerprint,
      contextOptions: options.contextOptions,
      postconditions,
      satisfiedPostconditions: options.satisfiedPostconditions,
      pendingPostconditionId: options.pendingPostconditionId,
      postconditionOptions: options.postconditionOptions,
    });

    return result;
  }

  private async prepareDependencyExecution(
    options: StartExecutionOptions,
    provider?: ReferenceResolutionProvider
  ): Promise<import('../types/dependency.js').DependencyGraph> {
    const scan = options.deploymentContext.scanResult;
    scan.dependencyResult = await refreshReferenceEvidence(
      scan.dependencyResult,
      options.targetOrg,
      scan.apiVersion ?? '67.0',
      provider
    );
    if (!options.destructive && options.targetOrg)
      await this.assertDynamicQueryFieldsAreSafe(scan.dependencyResult, options.targetOrg);
    return getExecutionGraph(scan.dependencyResult);
  }

  private async assertDynamicQueryFieldsAreSafe(
    dependencyResult: DeploymentContext['scanResult']['dependencyResult'],
    targetOrg: string
  ): Promise<void> {
    const validation = await this.dynamicQueryTargetValidator.validate(dependencyResult, targetOrg);
    if (validation.missingFields.length === 0) {
      return;
    }

    throw new Error(this.formatDynamicQueryFieldError(validation));
  }

  private formatDynamicQueryFieldError(validation: DynamicQueryTargetValidationResult): string {
    return [
      'Dynamic SOQL prerequisites are missing in the target org.',
      ...validation.missingFields.map(
        (field) =>
          `- ${field.consumerNodeId} requires ${field.fieldNodeId} (${field.reason ?? 'dynamic query reference'}).`
      ),
      'Install the missing CustomField metadata in an earlier wave or deploy it to the target org before this consumer.',
    ].join('\n');
  }
}
