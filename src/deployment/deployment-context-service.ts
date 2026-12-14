import {
  ProjectAnalysisService,
  type ProjectAnalysisAIContext,
  type ProjectAnalysisMessages,
} from '../analysis/project-analysis-service.js';
import type { ScanResult } from '../services/metadata-scanner-service.js';
import type { DeploymentOrderConflict, Wave } from '../waves/wave-builder.js';
import type { CommitScopeOptions, CommitScopeSummary } from './commit-scope-service.js';

export type DeploymentAIContext = ProjectAnalysisAIContext;

export type DeploymentContextMessages = ProjectAnalysisMessages;

export type DeploymentContext = {
  scanResult: ScanResult;
  orderedWaves: Wave[];
  aiContext?: DeploymentAIContext;
  commitScope?: CommitScopeSummary;
  identicalMetadata?: import('../analysis/identical-metadata.js').IdenticalMetadataProof;
  messages: DeploymentContextMessages;
  stageConflicts?: DeploymentOrderConflict[];
};

export type DeploymentContextBuildOptions = {
  targetOrg?: string;
  sourcePath?: string;
  useAI?: boolean;
  orgType?: string;
  industry?: string;
  commitScope?: CommitScopeOptions;
  skipIdentical?: string[];
  explainStageConflicts?: boolean;
};

type DeploymentContextServiceDependencies = ConstructorParameters<typeof ProjectAnalysisService>[0];

export class DeploymentContextService {
  private readonly projectAnalysisService: ProjectAnalysisService;

  public constructor(dependencies: DeploymentContextServiceDependencies = {}) {
    this.projectAnalysisService = new ProjectAnalysisService(dependencies);
  }

  public async buildContext(options: DeploymentContextBuildOptions = {}): Promise<DeploymentContext> {
    const analysis = await this.projectAnalysisService.buildAnalysis(options);
    return {
      scanResult: analysis.scanResult,
      orderedWaves: analysis.orderedWaves,
      aiContext: analysis.aiContext,
      commitScope: analysis.commitScope,
      identicalMetadata: analysis.identicalMetadata,
      messages: analysis.messages,
      stageConflicts: analysis.stageConflicts,
    };
  }
}
