import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect } from 'chai';
import { describe, it, afterEach } from 'mocha';
import { parseCustomMetadataRecordComponent } from '../../../src/services/scanners/data-metadata-scanner.js';

describe('Configured query API declarations', () => {
  const roots: string[] = [];
  afterEach(async () => {
    await Promise.all(roots.splice(0).map(async (root) => rm(root, { recursive: true, force: true })));
  });

  async function fixture(description?: string, help?: string): Promise<string> {
    const root = await mkdtemp(path.join(os.tmpdir(), 'query-api-'));
    roots.push(root);
    await mkdir(path.join(root, 'customMetadata'));
    await mkdir(path.join(root, 'objects/Settings__mdt/fields'), { recursive: true });
    const record = path.join(root, 'customMetadata/Settings.Default.md-meta.xml');
    await writeFile(
      record,
      '<CustomMetadata><label>Default</label><values><field>Query__c</field><value>SELECT Id, Metadata FROM Flow</value></values></CustomMetadata>'
    );
    if (description !== undefined)
      await writeFile(
        path.join(root, 'objects/Settings__mdt/fields/Query__c.field-meta.xml'),
        `<CustomField><fullName>Query__c</fullName><type>LongTextArea</type><description>${description}</description><inlineHelpText>${
          help ?? ''
        }</inlineHelpText></CustomField>`
      );
    return record;
  }

  it('uses a distinct Tooling schema dependency only for an explicit paired declaration', async () => {
    const result = await parseCustomMetadataRecordComponent(
      await fixture('SOQL query for Tooling API to retrieve Flow metadata', 'SOQL query for Tooling API Flow retrieval')
    );
    expect([...result.dependencies]).to.have.members([
      'CustomObject:Settings__mdt',
      'ToolingField:Flow.Metadata',
      'CustomField:Settings__mdt.Query__c',
    ]);
  });

  for (const [description, help] of [
    [undefined, undefined],
    ['Flow query', 'Tooling API example'],
    ['Not a SOQL query for Tooling API', 'SOQL query for Tooling API'],
    ['SOQL query for Tooling API', 'SOQL query for Data API'],
    ['SOQL query for Tooling API', undefined],
    ['SOQL query for Tooling API is not used here', 'SOQL query for Tooling API'],
  ]) {
    it(`does not infer Tooling from incomplete or contradictory documentation: ${description}/${help}`, async () => {
      const result = await parseCustomMetadataRecordComponent(await fixture(description, help));
      expect([...result.dependencies]).to.have.members(['CustomObject:Settings__mdt', 'CustomField:Flow.Metadata']);
    });
  }
});
