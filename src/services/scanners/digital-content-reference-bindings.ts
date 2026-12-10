import type { MetadataComponent } from '../../types/metadata.js';
import { buildScannerError } from './scanner-runtime.js';

export function bindDigitalContentReferences(
  components: MetadataComponent[],
  targets: ReadonlyMap<string, string[]>,
  errors: string[],
  ambiguityMessage: string
): void {
  for (const component of components)
    for (const reference of [...component.dependencies]) {
      const matches = targets.get(reference);
      if (!matches?.length) continue;
      if (matches.length !== 1) {
        errors.push(buildScannerError('DigitalExperience', component.filePath, new Error(ambiguityMessage)));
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
