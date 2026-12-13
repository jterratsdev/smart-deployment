import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { expect } from 'chai';
import { describe, it, beforeEach, afterEach } from 'mocha';
import { scanAdditionalMetadata } from '../../../src/services/scanners/additional-metadata-scanner.js';
import { resolveLocalComponentReferences } from '../../../src/services/scanners/local-component-reference-resolver.js';
import {
  nativePageCandidates,
  NativePageReferenceProvider,
} from '../../../src/deployment/native-page-reference-provider.js';
import { nativePageArtifacts } from '../../../src/deployment/native-page-artifacts.js';
import type { DependencyAnalysisResult } from '../../../src/types/dependency.js';
import type { MetadataComponent } from '../../../src/types/metadata.js';

describe('Existing ExperienceBundle validation', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'sd-site-'));
  });
  afterEach(async () => rm(root, { recursive: true, force: true }));
  async function put(file: string, data: string): Promise<void> {
    const dest = path.join(root, file);
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, data);
  }
  async function scan() {
    await put(
      'experiences/Portal.site-meta.xml',
      '<ExperienceBundle><label>Portal</label><type>ChatterNetworkPicasso</type><urlPathPrefix>portal/s</urlPathPrefix></ExperienceBundle>'
    );
    await put(
      'experiences/Portal/views/home.json',
      JSON.stringify({
        type: 'view',
        id: 'a',
        componentName: 'forceCommunity:home',
        components: [{ type: 'component', componentName: 'c:local' }],
      })
    );
    const errors: string[] = [];
    const components = await scanAdditionalMetadata(root, errors, () => false);
    expect(errors).to.deep.equal([]);
    return components;
  }
  function candidates(components: MetadataComponent[]) {
    const map = new Map(components.map((c) => [c.type + ':' + c.name, c]));
    return nativePageCandidates({
      components: map,
      graph: new Map([...map].map(([k, c]) => [k, c.dependencies])),
    } as unknown as DependencyAnalysisResult);
  }
  it('requires a unique local network and keeps a custom component separate from platform evidence', async () => {
    const network = '<Network><picassoSite>Portal</picassoSite><site>Site</site></Network>';
    await put('networks/My Site.network-meta.xml', network);
    const components = await scan();
    const bundle = components.find((c) => c.type === 'ExperienceBundle')!;
    const local = resolveLocalComponentReferences([
      bundle,
      { ...bundle, type: 'AuraDefinitionBundle', name: 'local', dependencies: new Set() },
    ])[0];
    expect([...local.dependencies]).to.include.members(['Network:My Site', 'AuraDefinitionBundle:local']);
    expect(candidates([local])[0].references).to.have.members([
      'ExperienceConfiguration:Portal',
      'ExperienceComponent:forceCommunity%3Ahome',
    ]);
    expect([...bundle.dependencies]).to.include('ExperienceComponent:c%3Alocal');
    await put('networks/Other.network-meta.xml', network);
    expect(candidates(await scan())).to.be.empty;
  });
  it('copies the exact descriptor and resources and rejects subsequent changes', async () => {
    await put(
      'networks/Portal.network-meta.xml',
      '<Network><picassoSite>Portal</picassoSite><site>Site</site></Network>'
    );
    const pages = candidates(await scan());
    expect(pages).to.have.length(1);
    const provider = new NativePageReferenceProvider(
      pages,
      { resolve: async () => ({ target: { orgId: 'org', principal: 'user', apiVersion: '67.0' }, observations: [] }) },
      async (sources) => {
        const artifacts = nativePageArtifacts(sources[0], 'a'.repeat(24));
        expect(artifacts.map((a) => a.relativePath)).to.have.members([
          'main/default/experiences/Portal.site-meta.xml',
          'main/default/experiences/Portal/views/home.json',
        ]);
        return { succeeded: true, jobId: 'job' };
      }
    );
    const result = await provider.resolve(pages[0].references, 'org', '67.0');
    expect(result.observations).to.have.length(2);
    await put('experiences/Portal/views/home.json', '{}');
    const error = await provider.assertSourcesUnchanged().then(
      () => undefined,
      (e: Error) => e
    );
    expect(error).to.be.instanceOf(Error);
  });
});
