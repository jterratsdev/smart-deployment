import { MetadataScannerService } from '../services/metadata-scanner-service.js';
import { SfCliSpecialDeploymentTargetLookup } from './special-deployment-target-lookup.js';
import { getChangedPaths } from './special-deployment-changes.js';
import { createSpecialDeploymentProviders } from './providers/provider-registry.js';
import type {
  ProviderContext,
  SpecialDeploymentPlan,
  SpecialDeploymentPlanOptions,
} from './providers/provider-contract.js';
export type {
  SpecialDeploymentCommand,
  SpecialDeploymentPhase,
  SpecialDeploymentPhaseKind,
  SpecialDeploymentPlan,
  SpecialDeploymentPlanOptions,
} from './providers/provider-contract.js';

export class SpecialDeploymentPlanService {
  public async buildPlan(options: SpecialDeploymentPlanOptions = {}): Promise<SpecialDeploymentPlan> {
    const scanner = options.scanner ?? new MetadataScannerService();
    const scanResult = await scanner.scan({ sourcePath: options.sourcePath });
    const projectRoot = scanResult.projectRoot;
    const changedPathProvider = options.changedPathProvider ?? getChangedPaths;
    const changedPaths = await changedPathProvider(projectRoot, options.since);
    const context: ProviderContext = {
      projectRoot,
      apiVersion: scanResult.apiVersion,
      components: scanResult.components,
      changedPaths,
      since: options.since,
      targetOrg: options.targetOrg,
      dryRun: options.dryRun ?? true,
      autoActivate: options.autoActivate ?? false,
      targetLookup: options.targetLookup ?? new SfCliSpecialDeploymentTargetLookup(),
    };

    const providers = createSpecialDeploymentProviders();

    const phases = await Promise.all(providers.map(async (provider) => provider.plan(context)));
    const phaseErrors = phases.flatMap((phase) => phase.errors ?? []);
    const warnings = [...scanResult.warnings, ...phases.flatMap((phase) => phase.warnings ?? [])];

    return {
      success: scanResult.errors.length === 0 && phaseErrors.length === 0,
      projectRoot,
      apiVersion: scanResult.apiVersion,
      targetOrg: options.targetOrg,
      since: options.since,
      dryRun: context.dryRun,
      autoActivate: context.autoActivate,
      phases,
      warnings,
      errors: [...scanResult.errors, ...phaseErrors],
    };
  }
}
