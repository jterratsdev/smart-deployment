import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect } from 'chai';
import { afterEach, beforeEach, describe, it } from 'mocha';
import { scanAdditionalMetadata } from '../../../src/services/scanners/additional-metadata-scanner.js';
import { WaveManifestService } from '../../../src/deployment/wave-manifest-service.js';
import { WaveBuilder } from '../../../src/waves/wave-builder.js';

describe('External service registration inventory', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'sd-external-services-'));
    await mkdir(path.join(root, 'externalServiceRegistrations'));
  });
  afterEach(async () => rm(root, { recursive: true, force: true }));
  const xml = (reference: string): string =>
    `<ExternalServiceRegistration><label>Bank</label><status>Complete</status>${reference}<schema>{}</schema><operations><name>addaccount</name><active>false</active></operations></ExternalServiceRegistration>`;
  const put = async (name: string, content: string): Promise<void> =>
    writeFile(path.join(root, 'externalServiceRegistrations', `${name}.externalServiceRegistration-meta.xml`), content);

  it('retains credential prerequisites, source and exact manifest members without inventing actions', async () => {
    const original = xml('<namedCredentialReference>Bank</namedCredentialReference>');
    await put('BankV2', original);
    const errors: string[] = [];
    const components = await scanAdditionalMetadata(root, errors, () => false);
    expect(errors).to.deep.equal([]);
    expect(components).to.have.length(1);
    expect(components[0].type).to.equal('ExternalServiceRegistration');
    expect([...components[0].dependencies]).to.deep.equal(['NamedCredential:Bank']);
    const graph = new Map([
      ['NamedCredential:Bank', new Set<string>()],
      ['ExternalServiceRegistration:BankV2', components[0].dependencies],
      ['Flow:Consumer', new Set(['ExternalServiceRegistration:BankV2'])],
    ]);
    const waves = new WaveBuilder().generateWaves(graph);
    expect(waves.unplacedComponents).to.deep.equal([]);
    const position = (id: string): number => waves.waves.findIndex((wave) => wave.components.includes(id));
    expect(position('NamedCredential:Bank')).to.be.lessThan(position('ExternalServiceRegistration:BankV2'));
    expect(position('ExternalServiceRegistration:BankV2')).to.be.lessThan(position('Flow:Consumer'));
    expect(await readFile(components[0].filePath, 'utf8')).to.equal(original);
    const componentMap = new Map(components.map((c) => [`${c.type}:${c.name}`, c]));
    const manifest = await new WaveManifestService().generateManifest({
      baseDir: root,
      waveNumber: 1,
      components: [...componentMap.keys()],
      componentMap,
      apiVersion: '67.0',
    });
    expect(await readFile(manifest, 'utf8'))
      .to.include('<name>ExternalServiceRegistration</name>')
      .and.include('<members>BankV2</members>');
  });

  it('retains both declared credential names conservatively and honors ignores', async () => {
    await put(
      'Bank',
      xml('<namedCredential>Legacy</namedCredential><namedCredentialReference>Current</namedCredentialReference>')
    );
    await put('Ignored', '<ExternalServiceRegistration/>');
    const errors: string[] = [];
    const components = await scanAdditionalMetadata(root, errors, (file) => file.includes('Ignored'));
    expect(errors).to.deep.equal([]);
    expect(components).to.have.length(1);
    expect([...components[0].dependencies]).to.have.members(['NamedCredential:Legacy', 'NamedCredential:Current']);
  });

  it('reports malformed definitions and unsupported provider or ID bindings instead of silently dropping them', async () => {
    const invalid = [
      '<Other/>',
      '<ExternalServiceRegistration/>',
      xml('<namedCredentialReference>Bank:invalid</namedCredentialReference>'),
      xml('<namedCredentialReferenceId>0XA000000000001AAA</namedCredentialReferenceId>'),
      xml('<namedCredentialReference>0XA000000000001AAA</namedCredentialReference>'),
      xml(
        '<registrationProviderType>ApexRest</registrationProviderType><registrationProviderAsset>API</registrationProviderAsset>'
      ),
      xml('<namedCredentialReference>Bank</namedCredentialReference>') + '<Other/>',
      '<ExternalServiceRegistration><label>Bank</ExternalServiceRegistration>',
    ];
    await Promise.all(invalid.map((content, i) => put(`Bad${i}`, content)));
    const errors: string[] = [];
    expect(await scanAdditionalMetadata(root, errors, () => false)).to.deep.equal([]);
    expect(errors).to.have.length(invalid.length);
  });
});
