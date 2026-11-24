import type { MetadataScannerService } from '../../services/metadata-scanner-service.js';
import type { MetadataComponent } from '../../types/metadata.js';
import type { OmniStudioChannelClassification } from '../omnistudio-channel-classifier.js';
import type { SpecialDeploymentTargetLookup } from '../special-deployment-target-lookup.js';

export type SpecialDeploymentPhaseKind =
  | 'core-metadata'
  | 'agentforce-publish'
  | 'agentforce-activate'
  | 'ai-evaluations'
  | 'community-publish'
  | 'omnistudio-vlocity';

export type SpecialDeploymentCommand = {
  tool: 'sf' | 'vlocity';
  args: string[];
  reason: string;
};

export type SpecialDeploymentPhase = {
  kind: SpecialDeploymentPhaseKind;
  label: string;
  components: string[];
  excludedTypes?: string[];
  changedPaths?: string[];
  commands: SpecialDeploymentCommand[];
  skipped: boolean;
  skipReason?: string;
  errors?: string[];
  warnings?: string[];
  classifications?: OmniStudioChannelClassification[];
};

export type SpecialDeploymentPlan = {
  success: boolean;
  projectRoot: string;
  apiVersion: string;
  targetOrg?: string;
  since?: string;
  dryRun: boolean;
  autoActivate: boolean;
  phases: SpecialDeploymentPhase[];
  warnings: string[];
  errors: string[];
};

export type SpecialDeploymentPlanOptions = {
  sourcePath?: string;
  since?: string;
  targetOrg?: string;
  dryRun?: boolean;
  autoActivate?: boolean;
  scanner?: Pick<MetadataScannerService, 'scan'>;
  changedPathProvider?: (projectRoot: string, since?: string) => Promise<string[]>;
  targetLookup?: SpecialDeploymentTargetLookup;
};

export type ProviderContext = {
  projectRoot: string;
  apiVersion: string;
  components: MetadataComponent[];
  changedPaths: string[];
  since?: string;
  targetOrg?: string;
  dryRun: boolean;
  autoActivate: boolean;
  targetLookup: SpecialDeploymentTargetLookup;
};

export type SpecialDeploymentProvider = {
  readonly kind: SpecialDeploymentPhaseKind;
  plan(context: ProviderContext): Promise<SpecialDeploymentPhase>;
};
