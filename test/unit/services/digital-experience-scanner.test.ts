import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as os from 'node:os';
import { expect } from 'chai';
import { beforeEach, afterEach, describe, it } from 'mocha';
import { scanDigitalExperiences } from '../../../src/services/scanners/digital-experience-scanner.js';
import { DependencyGraphBuilder } from '../../../src/dependencies/dependency-graph-builder.js';
import { WaveBuilder } from '../../../src/waves/wave-builder.js';

describe('Digital Experience inventory', () => {
  let root: string;
  const workspace = 'digitalExperiences/site/Portal';
  const item = `${workspace}/sfdc_cms__view/Home`;
  async function write(file: string, content: string) {
    await fs.mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await fs.writeFile(path.join(root, file), content);
  }
  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'digital-inventory-'));
    await write(
      `${workspace}/Portal.digitalExperience-meta.xml`,
      '<DigitalExperienceBundle><label>Portal</label></DigitalExperienceBundle>'
    );
    await write(`${item}/_meta.json`, JSON.stringify({ apiName: 'Home', type: 'sfdc_cms__view', path: '' }));
    await write(`${item}/content.json`, JSON.stringify({ type: 'sfdc_cms__view', contentBody: {} }));
    await write(
      'digitalExperienceConfigs/Portal.digitalExperienceConfig-meta.xml',
      '<DigitalExperienceConfig><label>Portal</label><space>site/Portal</space></DigitalExperienceConfig>'
    );
  });
  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it('uses native identities and keeps workspace prerequisites and configuration guards', async () => {
    const errors: string[] = [];
    const results = await scanDigitalExperiences(root, errors, () => false);
    expect(errors).to.deep.equal([]);
    expect(results.map((c) => `${c.type}:${c.name}`)).to.have.members([
      'DigitalExperienceBundle:site/Portal',
      'DigitalExperience:site/Portal.sfdc_cms__view/Home',
      'DigitalExperienceConfig:Portal',
    ]);
    expect([...results.find((c) => c.type === 'DigitalExperience')!.dependencies]).to.have.members([
      'DigitalExperienceBundle:site/Portal',
      'DigitalExperienceContentConfiguration:site%2FPortal.sfdc_cms__view%2FHome',
      'DigitalExperienceAppPage:site%2FPortal',
    ]);
    expect([...results.find((c) => c.type === 'DigitalExperienceConfig')!.dependencies]).to.include(
      'DigitalExperienceBundle:site/Portal'
    );
  });

  it('rejects a descriptor with an identity different from its source directory', async () => {
    await write(`${item}/_meta.json`, JSON.stringify({ apiName: 'Other', type: 'sfdc_cms__view', path: '' }));
    const errors: string[] = [];
    const result = await scanDigitalExperiences(root, errors, () => false);
    expect(errors).to.have.length(1);
    expect(result.map((c) => c.type)).to.deep.equal(['DigitalExperienceConfig']);
  });

  it('admits scalar site settings for exact native validation without removing its guard', async () => {
    const site = `${workspace}/sfdc_cms__site/Portal`;
    await write(`${site}/_meta.json`, JSON.stringify({ apiName: 'Portal', type: 'sfdc_cms__site', path: '' }));
    const content = {
      type: 'sfdc_cms__site',
      title: 'Portal',
      contentBody: {
        authenticationType: 'AUTHENTICATED_WITH_PUBLIC_ACCESS_ENABLED',
        geoBotsAllowed: false,
      },
    };
    await write(`${site}/content.json`, JSON.stringify(content));
    const components = await scanDigitalExperiences(root, [], () => false);
    const component = components.find((c) => c.name.endsWith('sfdc_cms__site/Portal'))!;
    expect(component.facts).to.deep.equal({ kind: 'digital-content', isNativeValidationSupported: true });
    expect(component.sourceDigest).to.match(/^[a-f0-9]{64}$/);
    expect([...component.dependencies]).to.have.members([
      'DigitalExperienceBundle:site/Portal',
      'DigitalExperienceContentConfiguration:site%2FPortal.sfdc_cms__site%2FPortal',
    ]);
    await write(
      `${site}/content.json`,
      JSON.stringify({ ...content, contentBody: { ...content.contentBody, webApp: 'c__Other' } })
    );
    const unsupported = await scanDigitalExperiences(root, [], () => false);
    expect(unsupported.find((c) => c.name.endsWith('sfdc_cms__site/Portal'))!.sourceDigest).to.equal(undefined);
  });

  it('preserves nested view component prerequisites alongside the configuration guard', async () => {
    await write(
      `${item}/content.json`,
      JSON.stringify({
        type: 'sfdc_cms__view',
        contentBody: {
          component: {
            type: 'component',
            definition: 'community_layout:sldsFlexibleLayout',
            children: [{ type: 'region', children: [{ type: 'component', definition: 'c:customPanel' }] }],
          },
        },
      })
    );
    const errors: string[] = [];
    const components = await scanDigitalExperiences(root, errors, () => false);
    expect(errors).to.deep.equal([]);
    const builder = new DependencyGraphBuilder();
    builder.addComponents(components);
    expect([...builder.build().graph.get('DigitalExperience:site/Portal.sfdc_cms__view/Home')!]).to.have.members([
      'DigitalExperienceBundle:site/Portal',
      'DigitalExperienceContentConfiguration:site%2FPortal.sfdc_cms__view%2FHome',
      'LightningComponentBundle:customPanel',
      'ExperienceComponent:community_layout%3AsldsFlexibleLayout',
      'DigitalExperienceAppPage:site%2FPortal',
    ]);
  });

  it('binds views through their workspace app page to its explicit active theme', async () => {
    const app = `${workspace}/sfdc_cms__appPage/Application`;
    await write(
      `${app}/_meta.json`,
      JSON.stringify({ apiName: 'Application', type: 'sfdc_cms__appPage', path: 'appPages' })
    );
    await write(
      `${app}/content.json`,
      JSON.stringify({ type: 'sfdc_cms__appPage', contentBody: { currentThemeId: 'SelectedTheme' } })
    );
    const components = await scanDigitalExperiences(root, [], () => false);
    const builder = new DependencyGraphBuilder();
    builder.addComponents(components);
    const graph = builder.build().graph;
    expect([...graph.get('DigitalExperience:site/Portal.sfdc_cms__view/Home')!])
      .to.include('DigitalExperience:site/Portal.sfdc_cms__appPage/Application')
      .and.not.include('DigitalExperienceAppPage:site%2FPortal');
    expect([...graph.get('DigitalExperience:site/Portal.sfdc_cms__appPage/Application')!]).to.include(
      'DigitalExperience:site/Portal.sfdc_cms__theme/SelectedTheme'
    );
    const ignored = await scanDigitalExperiences(root, [], (file) => file.includes('sfdc_cms__appPage'));
    expect([...ignored.find((c) => c.name.endsWith('sfdc_cms__view/Home'))!.dependencies]).to.include(
      'DigitalExperienceAppPage:site%2FPortal'
    );
  });

  it('keeps ambiguous app pages blocked instead of choosing one', async () => {
    for (const name of ['First', 'Second']) {
      const app = `${workspace}/sfdc_cms__appPage/${name}`;
      await write(`${app}/_meta.json`, JSON.stringify({ apiName: name, type: 'sfdc_cms__appPage', path: 'appPages' }));
      await write(
        `${app}/content.json`,
        JSON.stringify({ type: 'sfdc_cms__appPage', contentBody: { currentThemeId: 'Theme' } })
      );
    }
    const errors: string[] = [];
    const components = await scanDigitalExperiences(root, errors, () => false);
    expect(errors).to.have.length(1);
    expect(errors[0]).to.include('Multiple app pages');
    expect([...components.find((c) => c.name.endsWith('sfdc_cms__view/Home'))!.dependencies]).to.include(
      'DigitalExperienceAppPage:site%2FPortal'
    );
  });

  it('does not bind a view to another workspace app page', async () => {
    const other = 'digitalExperiences/site/Other';
    await write(
      `${other}/Other.digitalExperience-meta.xml`,
      '<DigitalExperienceBundle><label>Other</label></DigitalExperienceBundle>'
    );
    await write(
      `${other}/sfdc_cms__appPage/App/_meta.json`,
      JSON.stringify({ apiName: 'App', type: 'sfdc_cms__appPage', path: 'appPages' })
    );
    await write(
      `${other}/sfdc_cms__appPage/App/content.json`,
      JSON.stringify({ type: 'sfdc_cms__appPage', contentBody: { currentThemeId: 'Theme' } })
    );
    const components = await scanDigitalExperiences(root, [], () => false);
    expect([...components.find((c) => c.name.endsWith('sfdc_cms__view/Home'))!.dependencies])
      .to.include('DigitalExperienceAppPage:site%2FPortal')
      .and.not.include('DigitalExperience:site/Other.sfdc_cms__appPage/App');
  });

  it('keeps theme branding and layout links in the graph even when their targets are missing', async () => {
    const theme = `${workspace}/sfdc_cms__theme/Default`;
    await write(`${theme}/_meta.json`, JSON.stringify({ apiName: 'Default', type: 'sfdc_cms__theme', path: 'themes' }));
    await write(
      `${theme}/content.json`,
      JSON.stringify({
        type: 'sfdc_cms__theme',
        title: 'Default',
        urlName: 'default',
        contentBody: {
          activeBrandingSetId: 'Brand',
          definitionName: 'byo',
          layouts: [
            { layoutId: 'Header', layoutType: 'Inner' },
            { layoutId: 'Unavailable', layoutType: 'ServiceNotAvailable' },
          ],
        },
      })
    );
    const errors: string[] = [];
    const components = await scanDigitalExperiences(root, errors, () => false);
    expect(errors).to.deep.equal([]);
    const builder = new DependencyGraphBuilder();
    builder.addComponents(components);
    expect([...builder.build().graph.get('DigitalExperience:site/Portal.sfdc_cms__theme/Default')!]).to.have.members([
      'DigitalExperienceBundle:site/Portal',
      'DigitalExperience:site/Portal.sfdc_cms__brandingSet/Brand',
      'DigitalExperience:site/Portal.sfdc_cms__themeLayout/Header',
      'DigitalExperience:site/Portal.sfdc_cms__themeLayout/Unavailable',
    ]);
    await write(`${theme}/variant.json`, '{}');
    const variants = await scanDigitalExperiences(root, [], () => false);
    expect([...variants.find((c) => c.name.endsWith('sfdc_cms__theme/Default'))!.dependencies]).to.include(
      'DigitalExperienceContentConfiguration:site%2FPortal.sfdc_cms__theme%2FDefault'
    );
  });

  it('keeps a site workspace and its explicitly linked config in one deployment unit', async () => {
    const results = await scanDigitalExperiences(root, [], () => false);
    const bundle = results.find((component) => component.type === 'DigitalExperienceBundle')!;
    const config = results.find((component) => component.type === 'DigitalExperienceConfig')!;
    expect(bundle.dependencies.has('DigitalExperienceConfig:Portal')).to.equal(true);
    for (const [component, nodeId] of [
      [bundle, 'DigitalExperienceConfig:Portal'],
      [config, 'DigitalExperienceBundle:site/Portal'],
    ] as const)
      expect(component.dependencyDetails).to.deep.include({
        nodeId,
        kind: 'hard',
        source: 'parser',
        executionConstraint: 'same-transaction-allowed',
      });
    expect(bundle.dependencies.has('DigitalExperienceWorkspaceConfiguration:site%2FPortal')).to.equal(true);
    const builder = new DependencyGraphBuilder();
    builder.addComponents([bundle, config]);
    const analysis = builder.build();
    expect([...analysis.graph.get('DigitalExperienceBundle:site/Portal')!]).to.include(
      'DigitalExperienceWorkspaceConfiguration:site%2FPortal'
    );
    expect([...analysis.graph.get('DigitalExperienceConfig:Portal')!]).to.include(
      'DigitalExperienceSiteContext:Portal'
    );
    const identities = new Set(['DigitalExperienceBundle:site/Portal', 'DigitalExperienceConfig:Portal']);
    const localGraph = new Map(
      [...analysis.graph].map(([id, dependencies]) => [
        id,
        new Set([...dependencies].filter((dependency) => identities.has(dependency))),
      ])
    );
    const plan = new WaveBuilder({ dependencyEdges: analysis.edges }).generateWaves(localGraph);
    expect(plan.unplacedComponents).to.be.empty;
    expect(plan.waves).to.have.length(1);
    expect(plan.waves[0].components).to.have.members([...identities]);
  });

  it('does not guess a config link from matching filenames or an ignored config', async () => {
    await write(
      'digitalExperienceConfigs/Portal.digitalExperienceConfig-meta.xml',
      '<DigitalExperienceConfig><label>Portal</label><space>site/Other</space></DigitalExperienceConfig>'
    );
    const results = await scanDigitalExperiences(root, [], () => false);
    expect([...results.find((component) => component.type === 'DigitalExperienceBundle')!.dependencies]).not.to.include(
      'DigitalExperienceConfig:Portal'
    );
    const ignored = await scanDigitalExperiences(root, [], (file) => file.includes('digitalExperienceConfigs'));
    expect([...ignored.find((component) => component.type === 'DigitalExperienceBundle')!.dependencies]).not.to.include(
      'DigitalExperienceConfig:Portal'
    );
  });

  it('reports multiple configs for one workspace without choosing a winner', async () => {
    await write(
      'digitalExperienceConfigs/Other.digitalExperienceConfig-meta.xml',
      '<DigitalExperienceConfig><label>Other</label><space>site/Portal</space></DigitalExperienceConfig>'
    );
    const errors: string[] = [];
    const results = await scanDigitalExperiences(root, errors, () => false);
    expect(errors.some((error) => error.includes('Multiple Digital Experience configs'))).to.equal(true);
    expect([...results.find((component) => component.type === 'DigitalExperienceBundle')!.dependencies]).not.to.include(
      'DigitalExperienceConfig:Portal'
    );
  });

  it('uses the config label as the Network prerequisite for a fully interpreted site context', async () => {
    await write(
      'digitalExperienceConfigs/Portal.digitalExperienceConfig-meta.xml',
      '<DigitalExperienceConfig><label>My Portal</label><site><urlPathPrefix>portal</urlPathPrefix></site><space>site/Portal</space></DigitalExperienceConfig>'
    );
    const results = await scanDigitalExperiences(root, [], () => false);
    const config = results.find((component) => component.type === 'DigitalExperienceConfig')!;
    expect([...config.dependencies]).to.have.members(['DigitalExperienceBundle:site/Portal', 'Network:My Portal']);
    expect(config.dependencyDetails).to.deep.include({
      nodeId: 'Network:My Portal',
      kind: 'hard',
      source: 'parser',
      executionConstraint: 'must-exist-before',
    });
    const builder = new DependencyGraphBuilder();
    builder.addComponents(results.filter((component) => component.type !== 'DigitalExperience'));
    const analysis = builder.build();
    const graph = new Map(
      [...analysis.graph].map(([id, dependencies]) => [
        id,
        new Set(
          [...dependencies].filter((dependency) => !dependency.startsWith('DigitalExperienceWorkspaceConfiguration:'))
        ),
      ])
    );
    graph.set('Network:My Portal', new Set());
    const plan = new WaveBuilder({ dependencyEdges: analysis.edges }).generateWaves(graph);
    expect(plan.unplacedComponents).to.be.empty;
    expect(plan.waves[0].components).to.deep.equal(['Network:My Portal']);
    expect(plan.waves[1].components).to.have.members([
      'DigitalExperienceBundle:site/Portal',
      'DigitalExperienceConfig:Portal',
    ]);
  });

  for (const [space, extra] of [
    ['site/Portal', '<futureReference>Unknown</futureReference>'],
    ['general/Portal', ''],
  ])
    it(`retains unsupported context for ${space} with ${extra}`, async () => {
      await write(
        'digitalExperienceConfigs/Portal.digitalExperienceConfig-meta.xml',
        `<DigitalExperienceConfig><label>My Portal</label><site/><space>${space}</space>${extra}</DigitalExperienceConfig>`
      );
      const results = await scanDigitalExperiences(root, [], () => false);
      const config = results.find((component) => component.type === 'DigitalExperienceConfig')!;
      expect([...config.dependencies]).to.include('DigitalExperienceSiteContext:Portal');
      expect(config.dependencies.has('Network:My Portal')).to.equal(space.startsWith('site/'));
    });

  for (const site of [
    '',
    '<site><unknown>future</unknown></site>',
    '<site><urlPathPrefix><nested>value</nested></urlPathPrefix></site>',
  ])
    it(`retains the context guard for unsupported site structure ${site}`, async () => {
      await write(
        'digitalExperienceConfigs/Portal.digitalExperienceConfig-meta.xml',
        `<DigitalExperienceConfig><label>My Portal</label>${site}<space>site/Portal</space></DigitalExperienceConfig>`
      );
      const results = await scanDigitalExperiences(root, [], () => false);
      const config = results.find((component) => component.type === 'DigitalExperienceConfig')!;
      expect([...config.dependencies]).to.include.members(['Network:My Portal', 'DigitalExperienceSiteContext:Portal']);
    });

  it('rejects partial content ignores and orphan content, but honors whole item ignores', async () => {
    const errors: string[] = [];
    await scanDigitalExperiences(root, errors, (file) => file === path.join(root, item, 'content.json'));
    expect(errors).to.have.length(1);
    const ignored = await scanDigitalExperiences(root, [], (file) => file.startsWith(path.join(root, item)));
    expect(ignored.map((c) => c.type)).not.to.include('DigitalExperience');
    await fs.unlink(path.join(root, item, '_meta.json'));
    const orphanErrors: string[] = [];
    await scanDigitalExperiences(root, orphanErrors, () => false);
    expect(orphanErrors).to.have.length(1);
  });
});
