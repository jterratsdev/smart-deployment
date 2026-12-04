import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect } from 'chai';
import { afterEach, beforeEach, describe, it } from 'mocha';
import { scanAdditionalMetadata } from '../../../src/services/scanners/additional-metadata-scanner.js';
import { parseContentAsset } from '../../../src/parsers/content-asset-parser.js';
import { selectScopedSourceFiles } from '../../../src/deployment/scoped-source-selection.js';
import { WaveManifestService } from '../../../src/deployment/wave-manifest-service.js';

const definition = (links = '<organization><access>VIEWER</access></organization>'): string =>
  `<ContentAsset><masterLabel>Logo</masterLabel><language>en_US</language><isVisibleByExternalUsers>false</isVisibleByExternalUsers><relationships>${links}</relationships><versions><version><number>1</number><pathOnClient>logo.png</pathOnClient></version></versions></ContentAsset>`;

describe('Content asset inventory', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'sd-content-assets-'));
    await mkdir(path.join(root, 'contentassets'));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });
  async function asset(name: string, xml: string): Promise<void> {
    await writeFile(path.join(root, 'contentassets', `${name}.asset`), Buffer.from([0, 1, 2, 255]));
    await writeFile(path.join(root, 'contentassets', `${name}.asset-meta.xml`), xml);
  }

  it('includes both binary and descriptor without changing source bytes', async () => {
    await asset('Logo', definition());
    const errors: string[] = [];
    const components = await scanAdditionalMetadata(root, errors, () => false);
    expect(errors).to.deep.equal([]);
    expect(components.map((c) => `${c.type}:${c.name}`)).to.deep.equal(['ContentAsset:Logo']);
    expect(components[0].dependencies.size).to.equal(0);
    expect(await selectScopedSourceFiles(root, ['.'], components)).to.deep.equal([
      'contentassets/Logo.asset',
      'contentassets/Logo.asset-meta.xml',
    ]);
    expect(await readFile(components[0].filePath)).to.deep.equal(Buffer.from([0, 1, 2, 255]));
    const componentMap = new Map(components.map((c) => [`${c.type}:${c.name}`, c]));
    const manifest = await new WaveManifestService().generateManifest({
      baseDir: root,
      waveNumber: 1,
      components: [...componentMap.keys()],
      componentMap,
      apiVersion: '67.0',
    });
    expect(await readFile(manifest, 'utf8'))
      .to.include('<name>ContentAsset</name>')
      .and.include('<members>Logo</members>');
  });

  it('preserves unresolved network and library relationships instead of guessing metadata names', () => {
    const xml = definition(
      '<network><access>VIEWER</access><name>Site With Spaces</name></network><workspace><access>INFERRED</access><isManagingWorkspace>true</isManagingWorkspace><name>Company Assets</name></workspace>'
    ).replace('<language>', '<originNetwork>Site With Spaces</originNetwork><language>');
    expect([...parseContentAsset(xml)]).to.have.members([
      'ContentAssetLink:network:Site%20With%20Spaces',
      'ContentAssetLink:workspace:Company%20Assets',
    ]);
  });

  it('rejects missing companions and partial ignores while honoring whole-asset ignores', async () => {
    await asset('Ignored', definition());
    await asset('Partial', definition());
    await writeFile(path.join(root, 'contentassets', 'DescriptorOnly.asset-meta.xml'), definition());
    await writeFile(path.join(root, 'contentassets', 'BinaryOnly.asset'), Buffer.from([1]));
    const errors: string[] = [];
    expect(
      await scanAdditionalMetadata(root, errors, (file) => file.includes('Ignored') || file.endsWith('Partial.asset'))
    ).to.deep.equal([]);
    expect(errors).to.have.length(3);
  });

  it('rejects malformed versions, archive formats and unverified relationship shapes', () => {
    for (const xml of [
      '<Other/>',
      '<ContentAsset>',
      definition().replace('<number>1</number>', ''),
      definition().replace('<ContentAsset>', '<ContentAsset><format>ZippedVersions</format>'),
      definition().replace(
        '<versions>',
        '<versions><version><number>2</number><pathOnClient>other.png</pathOnClient></version>'
      ),
      definition('<network><access>VIEWER</access></network>'),
      definition('<unknown><access>VIEWER</access><name>X</name></unknown>'),
      definition('<organization><access>ADMIN</access></organization>'),
      definition().replace('<isVisibleByExternalUsers>false', '<isVisibleByExternalUsers>maybe'),
    ])
      expect(() => parseContentAsset(xml)).to.throw();
  });
});
