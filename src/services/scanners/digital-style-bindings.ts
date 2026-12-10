import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseDigitalStylesFile } from '../../parsers/digital-styles-parser.js';
import { digitalExperienceSource, digitalStyleReference } from '../../utils/digital-experience-source.js';
import type { MetadataComponent } from '../../types/metadata.js';
import { buildScannerError } from './scanner-runtime.js';
import { bindDigitalContentReferences } from './digital-content-reference-bindings.js';

export async function bindDigitalStyles(components: MetadataComponent[], errors: string[]): Promise<void> {
  const styles = new Map<string, string[]>();
  await Promise.all(
    components
      .filter((c) => c.type === 'DigitalExperience' && c.name.includes('.sfdc_cms__styles/'))
      .map(async (component) => {
        try {
          const workspace = digitalExperienceSource(component.filePath)?.workspace;
          const [descriptor, content] = await Promise.all([
            readFile(component.filePath, 'utf8'),
            readFile(path.join(path.dirname(component.filePath), 'content.json'), 'utf8'),
          ]);
          const style = parseDigitalStylesFile(descriptor, content);
          if (!workspace || !style) return;
          const reference = digitalStyleReference(workspace, style.fileName);
          styles.set(reference, [...(styles.get(reference) ?? []), `DigitalExperience:${component.name}`]);
        } catch (error) {
          errors.push(buildScannerError('DigitalExperience', component.filePath, error));
        }
      })
  );
  bindDigitalContentReferences(
    components,
    styles,
    errors,
    'Multiple styles match a Digital Experience stylesheet filename'
  );
}
