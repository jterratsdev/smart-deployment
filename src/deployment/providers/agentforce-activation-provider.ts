import type { ProviderContext, SpecialDeploymentPhase, SpecialDeploymentProvider } from './provider-contract.js';
import { findChangedNames, changedPathsFor, withTargetOrg } from './provider-utils.js';

export class AgentforceActivationProvider implements SpecialDeploymentProvider {
  public readonly kind = 'agentforce-activate' as const;
  public async plan(context: ProviderContext): Promise<SpecialDeploymentPhase> {
    const bundles = context.autoActivate ? findChangedNames(context, /(?:^|\/)aiAuthoringBundles\/([^/]+)\//u) : [];

    return {
      kind: 'agentforce-activate',
      label: 'Phase 3: Agentforce activation',
      components: bundles.map((name) => `AiAuthoringBundle:${name}`),
      changedPaths: changedPathsFor(context.changedPaths, 'aiAuthoringBundles/'),
      commands: bundles.map((name) => ({
        tool: 'sf',
        args: withTargetOrg(['agent', 'activate', '-n', name, '--version', `<published-version:${name}>`], context),
        reason: 'Activate the newly published Agentforce version only when explicitly requested.',
      })),
      skipped: bundles.length === 0,
      skipReason: context.autoActivate
        ? 'No changed aiAuthoringBundles detected.'
        : 'Activation is disabled by default.',
    };
  }
}
