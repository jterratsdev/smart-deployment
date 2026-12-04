import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect } from 'chai';
import { afterEach, beforeEach, describe, it } from 'mocha';
import { scanAdditionalMetadata } from '../../../src/services/scanners/additional-metadata-scanner.js';
import { WaveManifestService } from '../../../src/deployment/wave-manifest-service.js';

describe('Remote site inventory', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'sd-remote-sites-'));
    await mkdir(path.join(root, 'remoteSiteSettings'));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });
  const xml = (active: string, protocol: string, url: string): string =>
    `<RemoteSiteSetting><isActive>${active}</isActive><disableProtocolSecurity>${protocol}</disableProtocolSecurity><url>${url}</url></RemoteSiteSetting>`;

  it('preserves active and inactive remote sites and includes their exact manifest identities', async () => {
    const originals = [xml('true', 'false', 'https://example.com/api'), xml('false', 'true', 'http://example.com')];
    await Promise.all(
      originals.map((content, i) =>
        writeFile(path.join(root, 'remoteSiteSettings', `Site${i}.remoteSite-meta.xml`), content)
      )
    );
    const errors: string[] = [];
    const components = await scanAdditionalMetadata(root, errors, () => false);
    expect(errors).to.deep.equal([]);
    expect(components.map((c) => `${c.type}:${c.name}`)).to.have.members([
      'RemoteSiteSetting:Site0',
      'RemoteSiteSetting:Site1',
    ]);
    expect(components.every((c) => c.dependencies.size === 0)).to.equal(true);
    await Promise.all(
      components.map(async (c) =>
        expect(await readFile(c.filePath, 'utf8')).to.equal(originals[Number(c.name.slice(-1))])
      )
    );
    const componentMap = new Map(components.map((c) => [`${c.type}:${c.name}`, c]));
    const manifest = await new WaveManifestService().generateManifest({
      baseDir: root,
      waveNumber: 1,
      components: [...componentMap.keys()],
      componentMap,
      apiVersion: '67.0',
    });
    expect(await readFile(manifest, 'utf8'))
      .to.include('<name>RemoteSiteSetting</name>')
      .and.include('<members>Site0</members>')
      .and.include('<members>Site1</members>');
  });

  it('honors ignores and rejects invalid flags, roots and URLs', async () => {
    const invalid = [
      xml('yes', 'false', 'https://example.com'),
      xml('true', 'maybe', 'https://example.com'),
      xml('true', 'false', 'not-a-url'),
      xml('true', 'false', 'ftp://example.com'),
      '<RemoteSiteSetting/>',
      '<RemoteSiteSetting><isActive>true</RemoteSiteSetting>',
      '<Other/>',
      xml('true', 'false', 'https://example.com') + '<RemoteSiteSetting/>',
    ];
    await Promise.all(
      invalid.map((content, i) =>
        writeFile(path.join(root, 'remoteSiteSettings', `Bad${i}.remoteSite-meta.xml`), content)
      )
    );
    await writeFile(path.join(root, 'remoteSiteSettings', 'Ignored.remoteSite-meta.xml'), '<RemoteSiteSetting/>');
    const errors: string[] = [];
    expect(await scanAdditionalMetadata(root, errors, (file) => file.includes('Ignored'))).to.deep.equal([]);
    expect(errors).to.have.length(invalid.length);
  });
});
