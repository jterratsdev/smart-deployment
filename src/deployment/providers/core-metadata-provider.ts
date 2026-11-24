import {
  buildDataQualityRuleGuardError,
  findDataQualityRuleComponentKeys,
  isDataQualityRuleType,
} from '../data-quality-rule-guard.js';
import type { ProviderContext, SpecialDeploymentPhase, SpecialDeploymentProvider } from './provider-contract.js';
import { toComponentKey, withTargetOrg } from './provider-utils.js';

const CORE_EXCLUDED_TYPES = ['Bot', 'BotVersion', 'AiAuthoringBundle', 'AiEvaluationDefinition'];

export class CoreMetadataProvider implements SpecialDeploymentProvider {
  public readonly kind = 'core-metadata' as const;
  public async plan(context: ProviderContext): Promise<SpecialDeploymentPhase> {
    // AC-004 / security review F1: `ci-publish` builds its own core-metadata manifest and
    // never calls WaveManifestService, so that guard alone does not cover this path.
    // MatchingRules/DuplicateRule are excluded from the core phase here, and detecting any
    // becomes a phase error that blocks the plan (`success: false`), reusing the same
    // WaveManifestService guard message so both paths fail with the same evidence requirement.
    const dataQualityRuleKeys = findDataQualityRuleComponentKeys(context.components);
    const components = context.components
      .filter((component) => !CORE_EXCLUDED_TYPES.includes(component.type) && !isDataQualityRuleType(component.type))
      .map(toComponentKey)
      .sort();

    return {
      kind: 'core-metadata',
      label: 'Phase 1: Core metadata deploy',
      components,
      excludedTypes: [...CORE_EXCLUDED_TYPES],
      commands: [
        {
          tool: 'sf',
          args: withTargetOrg(['project', 'deploy', 'start', '--manifest', '<generated-core-manifest>'], context),
          reason: 'Deploy regular Salesforce metadata after excluding lifecycle-owned provider artifacts.',
        },
      ],
      skipped: components.length === 0,
      skipReason: components.length === 0 ? 'No core metadata components detected.' : undefined,
      errors: dataQualityRuleKeys.length > 0 ? [buildDataQualityRuleGuardError(dataQualityRuleKeys)] : undefined,
    };
  }
}
