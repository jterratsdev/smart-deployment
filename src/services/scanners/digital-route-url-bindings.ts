import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseDigitalRoutePath } from '../../parsers/digital-navigation-parser.js';
import { digitalExperienceSource, digitalRouteUrlReference } from '../../utils/digital-experience-source.js';
import type { MetadataComponent } from '../../types/metadata.js';
import { buildScannerError } from './scanner-runtime.js';
import { bindDigitalContentReferences } from './digital-content-reference-bindings.js';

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
  bindDigitalContentReferences(components, routes, errors, 'Multiple routes match a Digital Experience navigation URL');
}
