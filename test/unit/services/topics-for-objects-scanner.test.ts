import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { expect } from 'chai';
import { afterEach, beforeEach, describe, it } from 'mocha';
import { scanAdditionalMetadata } from '../../../src/services/scanners/additional-metadata-scanner.js';
import { WaveManifestService } from '../../../src/deployment/wave-manifest-service.js';

describe('TopicsForObjects inventory', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'sd-topics-inventory-'));
    await mkdir(path.join(root, 'topicsForObjects'));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('includes enabled and disabled settings in manifests with object dependencies and honors ignores', async () => {
    const definitions = [
      ['Account', 'true'],
      ['Parcel__c', 'false'],
      ['Ignored', 'true'],
    ];
    await Promise.all(
      definitions.map(([name, value]) =>
        writeFile(
          path.join(root, 'topicsForObjects', `${name}.topicsForObjects-meta.xml`),
          `<TopicsForObjects><entityApiName>${name}</entityApiName><enableTopics>${value}</enableTopics></TopicsForObjects>`
        )
      )
    );
    const errors: string[] = [];
    const components = await scanAdditionalMetadata(root, errors, (file) => file.includes('Ignored'));
    expect(errors).to.deep.equal([]);
    expect(components.map((c) => c.name)).to.have.members(['Account', 'Parcel__c']);
    for (const component of components) {
      expect(component.type).to.equal('TopicsForObjects');
      expect([...component.dependencies]).to.deep.equal([`CustomObject:${component.name}`]);
      expect(component.dependencyDetails).to.deep.equal([
        { nodeId: `CustomObject:${component.name}`, kind: 'hard', source: 'parser' },
      ]);
    }
    const componentMap = new Map(components.map((c) => [`${c.type}:${c.name}`, c]));
    const manifest = await new WaveManifestService().generateManifest({
      baseDir: root,
      waveNumber: 1,
      components: [...componentMap.keys()],
      componentMap,
      apiVersion: '67.0',
    });
    const xml = await readFile(manifest, 'utf8');
    expect(xml).to.include('<name>TopicsForObjects</name>');
    expect(xml).to.include('<members>Account</members>');
    expect(xml).to.include('<members>Parcel__c</members>');
    expect(xml).not.to.include('Ignored');
  });

  it('reports invalid settings without accepting a dependency-free component', async () => {
    await writeFile(
      path.join(root, 'topicsForObjects', 'Account.topicsForObjects-meta.xml'),
      '<TopicsForObjects><entityApiName>Contact</entityApiName><enableTopics>true</enableTopics></TopicsForObjects>'
    );
    const errors: string[] = [];
    expect(await scanAdditionalMetadata(root, errors, () => false)).to.deep.equal([]);
    expect(errors).to.have.length(1);
  });
});
