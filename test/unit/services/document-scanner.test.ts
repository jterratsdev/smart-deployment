import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect } from 'chai';
import { afterEach, beforeEach, describe, it } from 'mocha';
import { scanAdditionalMetadata } from '../../../src/services/scanners/additional-metadata-scanner.js';
import { WaveManifestService } from '../../../src/deployment/wave-manifest-service.js';

const folder =
  '<DocumentFolder><accessType>Public</accessType><name>Images</name><publicFolderAccess>ReadWrite</publicFolderAccess></DocumentFolder>';
const document =
  '<Document><name>Display label</name><internalUseOnly>false</internalUseOnly><public>true</public></Document>';
describe('Document inventory', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'sd-document-inventory-'));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });
  async function source(file: string, content: string | Buffer): Promise<void> {
    const target = path.join(root, 'documents', file);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content);
  }

  it('inventories folders and paired documents with native manifest names and prerequisites', async () => {
    await source('Images.documentFolder-meta.xml', folder);
    await source('Images/Logo.document-meta.xml', document);
    await source('Images/Logo.png', Buffer.from([0, 255]));
    const errors: string[] = [];
    const components = await scanAdditionalMetadata(root, errors, () => false);
    expect(errors).to.deep.equal([]);
    const componentMap = new Map(components.map((c) => [`${c.type}:${c.name}`, c]));
    expect([...componentMap.keys()]).to.have.members(['DocumentFolder:Images', 'Document:Images/Logo']);
    expect([...componentMap.get('Document:Images/Logo')!.dependencies]).to.deep.equal(['DocumentFolder:Images']);
    const manifest = await new WaveManifestService().generateManifest({
      baseDir: root,
      waveNumber: 1,
      components: [...componentMap.keys()],
      componentMap,
      apiVersion: '67.0',
    });
    const xml = await readFile(manifest, 'utf8');
    expect(xml)
      .to.include('<name>Document</name>')
      .and.include('<members>Images</members>')
      .and.include('<members>Images/Logo</members>');
    expect(xml).not.to.include('<name>DocumentFolder</name>');
    expect(await readFile(path.join(root, 'documents/Images/Logo.document-meta.xml'), 'utf8')).to.equal(document);
  });

  it('retains unverified folder sharing as a blocker', async () => {
    await source(
      'Shared.documentFolder-meta.xml',
      folder.replace('<accessType>Public</accessType>', '<accessType>Shared</accessType>')
    );
    const errors: string[] = [];
    const components = await scanAdditionalMetadata(root, errors, () => false);
    expect(errors).to.deep.equal([]);
    expect([...components[0].dependencies]).to.deep.equal(['DocumentFolderSharing:Shared']);
  });

  it('rejects incomplete pairs and conflicting flags, and honors whole component ignores', async () => {
    await source('Images/Ignored.document-meta.xml', document);
    await source('Images/Ignored.png', Buffer.from([0]));
    await source('Images/Missing.document-meta.xml', document);
    await source('Images/Orphan.png', Buffer.from([0]));
    await source(
      'Images/Invalid.document-meta.xml',
      document.replace('<internalUseOnly>false', '<internalUseOnly>true')
    );
    await source('Images/Invalid.png', Buffer.from([0]));
    const errors: string[] = [];
    expect(await scanAdditionalMetadata(root, errors, (file) => file.includes('Ignored'))).to.deep.equal([]);
    expect(errors).to.have.length(3);
  });
});
