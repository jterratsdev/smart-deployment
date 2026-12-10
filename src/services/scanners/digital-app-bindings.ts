import type { MetadataComponent } from '../../types/metadata.js';
import { digitalExperienceSource } from '../../utils/digital-experience-source.js';
import { buildScannerError } from './scanner-runtime.js';

/** A site workspace has one app page, whose active theme supplies the view layouts. */
export function bindDigitalAppPages(components: MetadataComponent[], errors: string[]): void {
  bindWorkspaceContent(components, errors, {
    consumer: 'view',
    provider: 'appPage',
    guard: 'DigitalExperienceAppPage',
    duplicate: 'Multiple app pages in a Digital Experience site workspace',
  });
}

export function bindDigitalRouteSites(components: MetadataComponent[], errors: string[]): void {
  bindWorkspaceContent(components, errors, {
    consumer: 'route',
    provider: 'site',
    guard: 'DigitalExperienceSite',
    duplicate: 'Multiple site settings in a Digital Experience site workspace',
  });
}

function bindWorkspaceContent(
  components: MetadataComponent[],
  errors: string[],
  binding: { consumer: string; provider: string; guard: string; duplicate: string }
): void {
  const providers = components.filter(
    (component) => component.type === 'DigitalExperience' && component.name.includes(`.sfdc_cms__${binding.provider}/`)
  );
  for (const consumer of components.filter(
    (component) => component.type === 'DigitalExperience' && component.name.includes(`.sfdc_cms__${binding.consumer}/`)
  )) {
    const workspace = digitalExperienceSource(consumer.filePath)?.workspace;
    if (!workspace?.startsWith('site/')) continue;
    const matches = providers.filter((provider) => digitalExperienceSource(provider.filePath)?.workspace === workspace);
    const nodeId =
      matches.length === 1
        ? `DigitalExperience:${matches[0].name}`
        : `${binding.guard}:${encodeURIComponent(workspace)}`;
    consumer.dependencies.add(nodeId);
    consumer.dependencyDetails = [...(consumer.dependencyDetails ?? []), { nodeId, kind: 'hard', source: 'parser' }];
    if (matches.length > 1)
      errors.push(buildScannerError('DigitalExperience', consumer.filePath, new Error(binding.duplicate)));
  }
}
