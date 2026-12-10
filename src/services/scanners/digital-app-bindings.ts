import type { MetadataComponent } from '../../types/metadata.js';
import { digitalExperienceSource } from '../../utils/digital-experience-source.js';
import { buildScannerError } from './scanner-runtime.js';

/** A site workspace has one app page, whose active theme supplies the view layouts. */
export function bindDigitalAppPages(components: MetadataComponent[], errors: string[]): void {
  const apps = components.filter(
    (component) => component.type === 'DigitalExperience' && component.name.includes('.sfdc_cms__appPage/')
  );
  for (const view of components.filter(
    (component) => component.type === 'DigitalExperience' && component.name.includes('.sfdc_cms__view/')
  )) {
    const workspace = digitalExperienceSource(view.filePath)?.workspace;
    if (!workspace?.startsWith('site/')) continue;
    const matches = apps.filter((app) => digitalExperienceSource(app.filePath)?.workspace === workspace);
    const nodeId =
      matches.length === 1
        ? `DigitalExperience:${matches[0].name}`
        : `DigitalExperienceAppPage:${encodeURIComponent(workspace)}`;
    view.dependencies.add(nodeId);
    view.dependencyDetails = [...(view.dependencyDetails ?? []), { nodeId, kind: 'hard', source: 'parser' }];
    if (matches.length > 1)
      errors.push(
        buildScannerError(
          'DigitalExperience',
          view.filePath,
          new Error('Multiple app pages in a Digital Experience site workspace')
        )
      );
  }
}
