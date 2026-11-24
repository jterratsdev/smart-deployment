import type { ProviderContext, SpecialDeploymentPhase, SpecialDeploymentProvider } from './provider-contract.js';
import { findChangedNames, changedPathsFor, withTargetOrg } from './provider-utils.js';

export class AgentforcePublishProvider implements SpecialDeploymentProvider {
  public readonly kind = 'agentforce-publish' as const;
  public async plan(context: ProviderContext): Promise<SpecialDeploymentPhase> {
    const bundles = findChangedNames(context, /(?:^|\/)aiAuthoringBundles\/([^/]+)\//u);

    return {
      kind: 'agentforce-publish',
      label: 'Phase 2: Agentforce authoring bundle publish',
      components: bundles.map((name) => `AiAuthoringBundle:${name}`),
      changedPaths: changedPathsFor(context.changedPaths, 'aiAuthoringBundles/'),
      commands: bundles.map((name) => ({
        tool: 'sf',
        args: withTargetOrg(['agent', 'publish', 'authoring-bundle', '-n', name, '--skip-retrieve', '--json'], context),
        reason: 'Publish changed Agentforce authoring bundle without retrieving generated version artifacts.',
      })),
      skipped: bundles.length === 0,
      skipReason: bundles.length === 0 ? 'No changed aiAuthoringBundles detected.' : undefined,
    };
  }
}
