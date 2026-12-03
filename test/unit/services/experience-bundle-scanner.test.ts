import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { expect } from 'chai';
import { afterEach, beforeEach, describe, it } from 'mocha';
import { scanAdditionalMetadata } from '../../../src/services/scanners/additional-metadata-scanner.js';
import { WaveManifestService } from '../../../src/deployment/wave-manifest-service.js';
import { selectScopedSourceFiles } from '../../../src/deployment/scoped-source-selection.js';

const descriptor =
  '<ExperienceBundle><label>Portal</label><type>ChatterNetworkPicasso</type><urlPathPrefix>portal/s</urlPathPrefix></ExperienceBundle>';
describe('ExperienceBundle inventory', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'sd-experience-inventory-'));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });
  async function source(file: string, content: string): Promise<void> {
    const target = path.join(root, 'experiences', file);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content);
  }
  async function bundle(): Promise<void> {
    await source('Portal.site-meta.xml', descriptor);
    await source('Portal/views/home.json', JSON.stringify({ type: 'view', id: 'home-id', componentName: 'c:home' }));
    await source('Portal/routes/home.json', JSON.stringify({ type: 'route', id: 'route-id', activeViewId: 'home-id' }));
  }

  it('keeps a complete bundle in manifests while preserving unresolved external prerequisites', async () => {
    await bundle();
    const errors: string[] = [];
    const components = await scanAdditionalMetadata(root, errors, () => false);
    expect(errors).to.deep.equal([]);
    expect(components).to.have.length(1);
    expect([...components[0].dependencies]).to.have.members([
      'ExperienceSiteContext:Portal',
      'ExperienceConfiguration:Portal',
      'ExperienceComponent:c%3Ahome',
    ]);
    const componentMap = new Map(components.map((c) => [`${c.type}:${c.name}`, c]));
    const manifest = await new WaveManifestService().generateManifest({
      baseDir: root,
      waveNumber: 1,
      components: [...componentMap.keys()],
      componentMap,
      apiVersion: '67.0',
    });
    const xml = await readFile(manifest, 'utf8');
    expect(xml).to.include('<name>ExperienceBundle</name>');
    expect(xml).to.include('<members>Portal</members>');
    expect(await selectScopedSourceFiles(root, ['experiences'], components)).to.have.members([
      'experiences/Portal.site-meta.xml',
      'experiences/Portal/views/home.json',
      'experiences/Portal/routes/home.json',
    ]);
  });

  it('honors whole-bundle ignores but rejects partial resource ignores', async () => {
    await bundle();
    const errors: string[] = [];
    expect(await scanAdditionalMetadata(root, errors, (file) => file.endsWith('Portal.site-meta.xml'))).to.deep.equal(
      []
    );
    expect(errors).to.deep.equal([]);
    expect(await scanAdditionalMetadata(root, errors, (file) => file.endsWith('views/home.json'))).to.deep.equal([]);
    expect(errors).to.have.length(1);
  });

  it('rejects missing companions, broken links, duplicate identities and malformed descriptors', async () => {
    await source('Missing.site-meta.xml', descriptor);
    await source('Orphan/views/home.json', '{}');
    await source('Bad.site-meta.xml', '<CustomSite/>');
    await source('Broken.site-meta.xml', descriptor);
    await source('Broken/routes/home.json', JSON.stringify({ type: 'route', activeViewId: 'missing' }));
    await source('Duplicate.site-meta.xml', descriptor);
    await source('Duplicate/config/a.json', JSON.stringify({ type: 'appPage', id: 'same' }));
    await source('Duplicate/config/b.json', JSON.stringify({ type: 'appPage', id: 'same' }));
    const errors: string[] = [];
    expect(await scanAdditionalMetadata(root, errors, () => false)).to.deep.equal([]);
    expect(errors).to.have.length(5);
  });
});
