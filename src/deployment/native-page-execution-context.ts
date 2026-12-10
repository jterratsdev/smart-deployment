import type { ReferenceResolutionProvider, ReferenceResolutionReport } from '../types/reference-resolution.js';
import {
  DeploymentContextService,
  type DeploymentContext,
  type DeploymentContextBuildOptions,
} from './deployment-context-service.js';
import { NativePageReferenceProvider, nativePageCandidates } from './native-page-reference-provider.js';
import { SfTargetReferenceProvider } from './sf-target-reference-provider.js';
import type { StartExecutionOptions } from './start-execution-service.js';
import type { NativePageValidator } from './native-page-validation.js';
import { assertReferenceTargetMatches } from './reference-evidence-preflight.js';

type NativePageExecutionDependencies = {
  validate?: NativePageValidator;
  buildContext?: (
    provider: ReferenceResolutionProvider,
    options: DeploymentContextBuildOptions
  ) => Promise<DeploymentContext>;
};

export async function prepareNativePageExecution(
  options: StartExecutionOptions,
  base?: ReferenceResolutionProvider,
  dependencies: NativePageExecutionDependencies = {}
): Promise<NativePageReferenceProvider | undefined> {
  if (options.destructive === true || !options.targetOrg) return undefined;
  if (options.nativePageProvider) {
    await options.nativePageProvider.assertSourcesUnchanged();
    return options.nativePageProvider;
  }
  const candidates = nativePageCandidates(options.deploymentContext.scanResult.dependencyResult);
  if (!candidates.length) return undefined;
  options.log(
    `Validating references in ${candidates.length} page, layout or workspace definition(s) without applying changes.`
  );
  const provider = new NativePageReferenceProvider(
    candidates,
    base ?? new SfTargetReferenceProvider(),
    dependencies.validate
  );
  const buildContext =
    dependencies.buildContext ??
    ((referenceProvider, buildOptions): Promise<DeploymentContext> =>
      new DeploymentContextService({ referenceProvider }).buildContext(buildOptions));
  const context = await buildContext(provider, {
    ...options.contextOptions,
    sourcePath: options.deploymentContext.scanResult.projectRoot,
    targetOrg: options.targetOrg,
  });
  assertReferenceTargetMatches(
    options.deploymentContext.scanResult.dependencyResult.referenceResolutions?.target,
    context.scanResult.dependencyResult.referenceResolutions?.target
  );
  Object.assign(options.deploymentContext, context);
  return provider;
}

export function selectPageReferenceProvider(
  native: NativePageReferenceProvider | undefined,
  fallback: ReferenceResolutionProvider | undefined
): ReferenceResolutionProvider | undefined {
  return native ?? fallback;
}

export function withNativePageSourceCheck(
  provider: NativePageReferenceProvider | undefined,
  check: () => Promise<ReferenceResolutionReport | undefined>
): () => Promise<ReferenceResolutionReport | undefined> {
  return async () => {
    await provider?.assertSourcesUnchanged();
    return check();
  };
}
