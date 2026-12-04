import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect } from 'chai';
import { afterEach, beforeEach, describe, it } from 'mocha';
import { scanAdditionalMetadata } from '../../../src/services/scanners/additional-metadata-scanner.js';
import { WaveManifestService } from '../../../src/deployment/wave-manifest-service.js';

describe('Trusted origin inventory', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'sd-trusted-origins-'));
    await Promise.all(['corsWhitelistOrigins', 'cspTrustedSites'].map((dir) => mkdir(path.join(root, dir))));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('preserves wildcard and extension origins, inactive CSP settings and exact manifest identities', async () => {
    const files = new Map([
      [
        'corsWhitelistOrigins/Wildcard.corsWhitelistOrigin-meta.xml',
        '<CorsWhitelistOrigin><urlPattern>https://*.example.com:8443</urlPattern></CorsWhitelistOrigin>',
      ],
      [
        'corsWhitelistOrigins/Extension.corsWhitelistOrigin-meta.xml',
        '<CorsWhitelistOrigin><urlPattern>chrome-extension://abcdefghijklmnopabcdefghijklmnop</urlPattern></CorsWhitelistOrigin>',
      ],
      [
        'cspTrustedSites/Trusted.cspTrustedSite-meta.xml',
        '<CspTrustedSite><endpointUrl>*.example.com</endpointUrl><isActive>false</isActive><canAccessCamera>false</canAccessCamera><isApplicableToConnectSrc>true</isApplicableToConnectSrc><context>All</context></CspTrustedSite>',
      ],
    ]);
    await Promise.all([...files].map(([file, xml]) => writeFile(path.join(root, file), xml)));
    const errors: string[] = [];
    const components = await scanAdditionalMetadata(root, errors, () => false);
    expect(errors).to.deep.equal([]);
    expect(components.map((c) => `${c.type}:${c.name}`)).to.have.members([
      'CorsWhitelistOrigin:Wildcard',
      'CorsWhitelistOrigin:Extension',
      'CspTrustedSite:Trusted',
    ]);
    await Promise.all(
      components.map(async (c) => {
        expect(c.dependencies.size).to.equal(0);
        expect(await readFile(c.filePath, 'utf8')).to.equal(files.get(path.relative(root, c.filePath)));
      })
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
      .to.include('<name>CorsWhitelistOrigin</name>')
      .and.include('<name>CspTrustedSite</name>')
      .and.include('<members>Trusted</members>')
      .and.include('<members>Wildcard</members>');
  });

  it('honors ignores and rejects missing or repeated required fields, invalid flags and malformed roots', async () => {
    const invalid = [
      '<CspTrustedSite><endpointUrl>example.com</endpointUrl></CspTrustedSite>',
      '<CspTrustedSite><endpointUrl>example.com</endpointUrl><isActive>yes</isActive></CspTrustedSite>',
      '<CspTrustedSite><endpointUrl>example.com</endpointUrl><isActive>true</isActive><canAccessCamera>maybe</canAccessCamera></CspTrustedSite>',
      '<CspTrustedSite><endpointUrl>a</endpointUrl><endpointUrl>b</endpointUrl><isActive>true</isActive></CspTrustedSite>',
      '<Other/>',
      '<CspTrustedSite><isActive>true</CspTrustedSite>',
      '<CspTrustedSite/><CspTrustedSite/>',
    ];
    await Promise.all(
      invalid.map((xml, i) => writeFile(path.join(root, 'cspTrustedSites', `Bad${i}.cspTrustedSite-meta.xml`), xml))
    );
    await writeFile(
      path.join(root, 'corsWhitelistOrigins', 'Bad.corsWhitelistOrigin-meta.xml'),
      '<CorsWhitelistOrigin><urlPattern> </urlPattern></CorsWhitelistOrigin>'
    );
    await writeFile(path.join(root, 'corsWhitelistOrigins', 'Ignored.corsWhitelistOrigin-meta.xml'), '<Other/>');
    const errors: string[] = [];
    expect(await scanAdditionalMetadata(root, errors, (file) => file.includes('Ignored'))).to.deep.equal([]);
    expect(errors).to.have.length(invalid.length + 1);
  });
});
