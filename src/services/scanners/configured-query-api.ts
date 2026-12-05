import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { DynamicQueryReference } from '../../parsers/dynamic-query-reference.js';
import { parseXml, validateXml } from '../../utils/xml.js';

type QueryFieldDefinition = {
  fullName?: string;
  type?: string;
  description?: string;
  inlineHelpText?: string;
};

function declaresTooling(definition: QueryFieldDefinition): boolean {
  const declarations = [definition.description, definition.inlineHelpText];
  return (
    ['Text', 'LongTextArea'].includes(definition.type ?? '') &&
    declarations.every(
      (text) =>
        typeof text === 'string' &&
        /^SOQL query for Tooling API\b/i.test(text.trim()) &&
        !/\b(?:Data API|not|never)\b/i.test(text)
    )
  );
}

/** Only an explicit, consistent declaration in both field documentation properties selects Tooling. */
export async function bindConfiguredQueryApis(
  metadataRoot: string,
  typeName: string,
  references: readonly DynamicQueryReference[]
): Promise<DynamicQueryReference[]> {
  return Promise.all(
    references.map(async (reference) => {
      const field = reference.source?.fieldName;
      if (!field || !/^[A-Za-z]\w*$/.test(field) || !/^[A-Za-z]\w*__mdt$/.test(typeName)) return reference;
      const file = path.join(metadataRoot, 'objects', typeName, 'fields', `${field}.field-meta.xml`);
      let xml: string;
      try {
        xml = await fs.readFile(file, 'utf8');
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return reference;
        throw error;
      }
      if (validateXml(xml) !== true) throw new Error(`Invalid configured query field XML: ${typeName}.${field}`);
      const definition = parseXml<{ CustomField?: QueryFieldDefinition }>(xml).CustomField;
      if (definition?.fullName !== field)
        throw new Error(`Configured query field identity mismatch: ${typeName}.${field}`);
      return declaresTooling(definition) ? { ...reference, api: 'tooling' } : reference;
    })
  );
}
