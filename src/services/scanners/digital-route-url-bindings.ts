import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseDigitalRoutePath } from '../../parsers/digital-navigation-parser.js';
import { digitalExperienceSource, digitalRouteUrlReference } from '../../utils/digital-experience-source.js';
import type { MetadataComponent } from '../../types/metadata.js';
import { buildScannerError } from './scanner-runtime.js';

export async function bindDigitalRouteUrls(components: MetadataComponent[], errors: string[]): Promise<void> {
  const routes = new Map<string, string[]>();
  for (const component of components.filter(
    (c) => c.type === 'DigitalExperience' && c.name.includes('.sfdc_cms__route/')
  )) {
    try {
      const workspace = digitalExperienceSource(component.filePath)?.workspace;
      const url = parseDigitalRoutePath(
        await readFile(path.join(path.dirname(component.filePath), 'content.json'), 'utf8')
      );
      if (!workspace || url === undefined) continue;
      const reference = digitalRouteUrlReference(workspace, url);
      routes.set(reference, [...(routes.get(reference) ?? []), `DigitalExperience:${component.name}`]);
    } catch (error) {
      errors.push(buildScannerError('DigitalExperience', component.filePath, error));
    }
  }
  for (const component of components)
    for (const reference of [...component.dependencies]) {
      const matches = routes.get(reference);
      if (!matches?.length) continue;
      if (matches.length !== 1) {
        errors.push(
          buildScannerError(
            'DigitalExperience',
            component.filePath,
            new Error('Multiple routes match a Digital Experience navigation URL')
          )
        );
        continue;
      }
      component.dependencies.delete(reference);
      component.dependencies.add(matches[0]);
      component.dependencyDetails = [
        ...(component.dependencyDetails ?? []).filter((detail) => detail.nodeId !== reference),
        { nodeId: matches[0], kind: 'hard', source: 'parser' },
      ];
    }
}
