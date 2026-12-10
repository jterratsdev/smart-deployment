import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { expect } from 'chai';
import { describe, it, beforeEach, afterEach } from 'mocha';
import { scanDigitalExperiences } from '../../../src/services/scanners/digital-experience-scanner.js';
import { DependencyGraphBuilder } from '../../../src/dependencies/dependency-graph-builder.js';
import {
  nativePageCandidates,
  NativePageReferenceProvider,
} from '../../../src/deployment/native-page-reference-provider.js';
import { resolveAnalysisReferences } from '../../../src/analysis/reference-resolution-service.js';

describe('Digital Experience route dependencies', () => {
  let root: string;
  const workspace = 'digitalExperiences/site/Portal';
  const id = 'DigitalExperience:site/Portal.sfdc_cms__route/Home';
  async function write(file: string, value: string) {
    await mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await writeFile(path.join(root, file), value);
  }
  async function item(type: string, name: string, body: unknown) {
    await write(`${workspace}/${type}/${name}/_meta.json`, JSON.stringify({ type, apiName: name, path: '' }));
    await write(`${workspace}/${type}/${name}/content.json`, JSON.stringify({ type, title: name, contentBody: body }));
  }
  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'route-scan-'));
    await write(
      `${workspace}/Portal.digitalExperience-meta.xml`,
      '<DigitalExperienceBundle><label>Portal</label></DigitalExperienceBundle>'
    );
    await item('sfdc_cms__route', 'Home', {
      activeViewId: 'actualView',
      configurationTags: [],
      pageAccess: 'UseParent',
      routeType: 'home',
      urlPrefix: '',
    });
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });
  async function scan() {
    const errors: string[] = [];
    const components = await scanDigitalExperiences(root, errors, () => false);
    const builder = new DependencyGraphBuilder();
    builder.addComponents(components);
    return { errors, components, graph: builder.build().graph };
  }
  it('keeps missing views and site context unresolved without guessing from route names', async () => {
    const result = await scan();
    expect(result.errors).to.deep.equal([]);
    expect([...result.graph.get(id)!]).to.have.members([
      'DigitalExperienceBundle:site/Portal',
      'DigitalExperience:site/Portal.sfdc_cms__view/actualView',
      'DigitalExperienceSite:site%2FPortal',
      'DigitalExperienceContentConfiguration:site%2FPortal.sfdc_cms__route%2FHome',
    ]);
    expect(result.components.find((c) => c.name.endsWith('sfdc_cms__route/Home'))!.sourceDigest).to.match(
      /^[a-f0-9]{64}$/
    );
  });
  it('binds the workspace site through its parsed source identity', async () => {
    await item('sfdc_cms__site', 'DifferentName', { authenticationType: 'AUTHENTICATED', geoBotsAllowed: false });
    const result = await scan();
    expect([...result.graph.get(id)!])
      .to.include('DigitalExperience:site/Portal.sfdc_cms__site/DifferentName')
      .and.not.include('DigitalExperienceSite:site%2FPortal');
    await item('sfdc_cms__site', 'SecondSite', { authenticationType: 'AUTHENTICATED' });
    const ambiguous = await scan();
    expect(ambiguous.errors).to.have.length(1);
    expect([...ambiguous.graph.get(id)!]).to.include('DigitalExperienceSite:site%2FPortal');
  });

  it('keeps view and site prerequisites after native configuration proof', async () => {
    const scanned = await scan();
    const builder = new DependencyGraphBuilder();
    builder.addComponents(scanned.components);
    const analysis = builder.build();
    const target = { orgId: '00D000000000001AAA', principal: '005000000000001AAA', apiVersion: '67.0' };
    const provider = new NativePageReferenceProvider(
      nativePageCandidates(analysis),
      {
        resolve: async (references) => ({
          target,
          observations: references.map((reference) => ({ reference, status: 'target-unknown', reason: 'unverified' })),
        }),
      },
      async () => ({ succeeded: true, jobId: 'job' })
    );
    const resolved = await resolveAnalysisReferences(analysis, { targetOrg: 'org', apiVersion: '67.0', provider });
    expect([...resolved.executionGraph!.get(id)!]).to.have.members([
      'DigitalExperienceBundle:site/Portal',
      'DigitalExperience:site/Portal.sfdc_cms__view/actualView',
      'DigitalExperienceSite:site%2FPortal',
    ]);
  });
});
