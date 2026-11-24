import type { ProviderContext, SpecialDeploymentPhase, SpecialDeploymentProvider } from './provider-contract.js';
import { findChangedNames, changedPathsFor, withTargetOrg } from './provider-utils.js';

export class CommunityPublishProvider implements SpecialDeploymentProvider {
  public readonly kind = 'community-publish' as const;
  public async plan(context: ProviderContext): Promise<SpecialDeploymentPhase> {
    const sites = findChangedNames(context, /(?:^|\/)digitalExperiences\/site\/([^/]+)\//u);

    return {
      kind: 'community-publish',
      label: 'Phase 5: Experience Cloud community publish',
      components: sites.map((name) => `DigitalExperience:${name}`),
      changedPaths: changedPathsFor(context.changedPaths, 'digitalExperiences/site/'),
      commands: sites.map((name) => ({
        tool: 'sf',
        args: withTargetOrg(['community', 'publish', '-n', name], context),
        reason: 'Publish changed LWR site to register route/view bindings after metadata deployment.',
      })),
      skipped: sites.length === 0,
      skipReason: sites.length === 0 ? 'No changed digitalExperiences/site directories detected.' : undefined,
    };
  }
}
