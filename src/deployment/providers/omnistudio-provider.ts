import { classifyOmniStudioChannels, type OmniStudioChannelClassification } from '../omnistudio-channel-classifier.js';
import type { ProviderContext, SpecialDeploymentPhase, SpecialDeploymentProvider } from './provider-contract.js';

export class OmniStudioVlocityProvider implements SpecialDeploymentProvider {
  public readonly kind = 'omnistudio-vlocity' as const;
  public async plan(context: ProviderContext): Promise<SpecialDeploymentPhase> {
    const classifications = await classifyOmniStudioChannels({
      projectRoot: context.projectRoot,
      changedPaths: context.changedPaths,
    });

    const managed = classifications.filter((entry) => entry.channel === 'managed-datapack').sort(byPath);
    const native = classifications.filter((entry) => entry.channel === 'native-metadata').sort(byPath);
    const blocked = classifications.filter((entry) => entry.channel === 'blocked').sort(byPath);

    const warnings: string[] = [];
    if (native.length > 0) {
      warnings.push(
        `Classified ${native.length} OmniStudio path(s) as native-metadata; excluded from the managed DataPack channel. Native deploy enablement is out of scope.`
      );
    }

    return {
      kind: 'omnistudio-vlocity',
      label: 'Optional phase: OmniStudio managed DataPack classification (import deferred)',
      components: [...new Set(managed.map((entry) => entry.artifactKey).filter(isDefined))].sort(),
      changedPaths: managed.map((entry) => entry.path),
      commands: [],
      skipped: classifications.length === 0,
      skipReason:
        classifications.length === 0
          ? 'No OmniStudio candidate paths detected.'
          : 'Managed DataPack import is deferred to a separately scoped lifecycle task with target evidence; this phase only classifies.',
      errors: blocked.map(
        (entry) =>
          `${entry.path}: ${entry.reason} — ${entry.evidence.join(' ')}${
            entry.remedy ? ` Remedy: ${entry.remedy}` : ''
          }`
      ),
      warnings: warnings.length > 0 ? warnings : undefined,
      classifications,
    };
  }
}

function byPath(left: OmniStudioChannelClassification, right: OmniStudioChannelClassification): number {
  return left.path.localeCompare(right.path);
}

function isDefined<T>(value: T | undefined): value is T {
  return value !== undefined;
}
