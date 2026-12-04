import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect } from 'chai';
import { afterEach, beforeEach, describe, it } from 'mocha';
import { scanAdditionalMetadata } from '../../../src/services/scanners/additional-metadata-scanner.js';
import { parseCustomFieldComponent } from '../../../src/services/scanners/data-metadata-scanner.js';
import { WaveManifestService } from '../../../src/deployment/wave-manifest-service.js';

describe('Global value set inventory', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'sd-global-values-'));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });
  async function source(file: string, xml: string): Promise<string> {
    const target = path.join(root, file);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, xml);
    return target;
  }

  it('inventories exact source names and retains field-to-value-set prerequisites in manifests', async () => {
    const xml =
      '<GlobalValueSet><masterLabel>Región</masterLabel><sorted>false</sorted><customValue><fullName>001</fullName><label>Uno</label><default>false</default></customValue></GlobalValueSet>';
    const file = await source('globalValueSets/pkg__Region.globalValueSet-meta.xml', xml);
    const field = await source(
      'objects/Account/fields/Region__c.field-meta.xml',
      '<CustomField><fullName>Region__c</fullName><type>Picklist</type><valueSet><valueSetName>pkg__Region</valueSetName></valueSet></CustomField>'
    );
    const errors: string[] = [];
    const components = await scanAdditionalMetadata(root, errors, () => false);
    expect(errors).to.deep.equal([]);
    expect(components.map((c) => `${c.type}:${c.name}`)).to.deep.equal(['GlobalValueSet:pkg__Region']);
    const parsed = await parseCustomFieldComponent(field);
    expect([...parsed.dependencies]).to.deep.equal(['GlobalValueSet:pkg__Region']);
    const componentMap = new Map(components.map((c) => [`${c.type}:${c.name}`, c]));
    const manifest = await new WaveManifestService().generateManifest({
      baseDir: root,
      waveNumber: 1,
      components: [...componentMap.keys()],
      componentMap,
      apiVersion: '67.0',
    });
    expect(await readFile(manifest, 'utf8'))
      .to.include('<name>GlobalValueSet</name>')
      .and.include('<members>pkg__Region</members>');
    expect(await readFile(file, 'utf8')).to.equal(xml);
  });

  it('honors ignored sets and reports malformed source definitions', async () => {
    await source('globalValueSets/Ignored.globalValueSet-meta.xml', '<GlobalValueSet/>');
    await source(
      'globalValueSets/Bad.globalValueSet-meta.xml',
      '<GlobalValueSet><masterLabel>Bad</masterLabel><sorted>maybe</sorted></GlobalValueSet>'
    );
    const errors: string[] = [];
    expect(await scanAdditionalMetadata(root, errors, (file) => file.includes('Ignored'))).to.deep.equal([]);
    expect(errors).to.have.length(1);
  });

  it('keeps inline value sets independent and rejects ambiguous global references', async () => {
    const file = await source(
      'objects/Account/fields/Local__c.field-meta.xml',
      '<CustomField><fullName>Local__c</fullName><type>Picklist</type><valueSet><valueSetDefinition><sorted>false</sorted></valueSetDefinition></valueSet></CustomField>'
    );
    expect([...(await parseCustomFieldComponent(file)).dependencies]).to.deep.equal([]);
    await Promise.all(
      ['<valueSetName>../Other</valueSetName>', '<valueSetName>One</valueSetName><valueSetName>Two</valueSetName>'].map(
        async (value, index) => {
          const invalidFile = await source(
            `objects/Account/fields/Bad${index}__c.field-meta.xml`,
            `<CustomField><fullName>Bad${index}__c</fullName><type>Picklist</type><valueSet>${value}</valueSet></CustomField>`
          );
          let error: unknown;
          try {
            await parseCustomFieldComponent(invalidFile);
          } catch (caught) {
            error = caught;
          }
          expect(error).to.be.instanceOf(Error);
        }
      )
    );
  });
});
