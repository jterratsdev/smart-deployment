import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { expect } from 'chai';
import { describe, it, beforeEach, afterEach } from 'mocha';
import { scanDigitalExperiences } from '../../../src/services/scanners/digital-experience-scanner.js';
import { DependencyGraphBuilder } from '../../../src/dependencies/dependency-graph-builder.js';
import { parseDigitalMobileRoutePaths } from '../../../src/parsers/digital-navigation-parser.js';

describe('Digital mobile navigation route links', () => {
  let root: string;
  const workspace = 'digitalExperiences/site/Portal';
  const mobileId = 'DigitalExperience:site/Portal.sfdc_cms__mobilePublisherConfig/mobile';
  const guard = 'DigitalExperienceRouteUrl:site%2FPortal:%2F';
  async function write(file: string, value: string) {
    await mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await writeFile(path.join(root, file), value);
  }
  async function item(type: string, name: string, body: unknown) {
    await write(`${workspace}/${type}/${name}/_meta.json`, JSON.stringify({ type, apiName: name, path: '' }));
    await write(`${workspace}/${type}/${name}/content.json`, JSON.stringify({ type, title: name, contentBody: body }));
  }
  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'mobile-routes-'));
    await write(
      `${workspace}/Portal.digitalExperience-meta.xml`,
      '<DigitalExperienceBundle><label>Portal</label></DigitalExperienceBundle>'
    );
    await item('sfdc_cms__mobilePublisherConfig', 'mobile', {
      nativeTabMenu: { menuItems: [{ name: 'Home', targetUrl: '/' }] },
    });
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });
  async function scan(ignore: (file: string) => boolean = () => false) {
    const errors: string[] = [];
    const components = await scanDigitalExperiences(root, errors, ignore);
    const builder = new DependencyGraphBuilder();
    builder.addComponents(components);
    return { errors, dependencies: [...builder.build().graph.get(mobileId)!] };
  }
  it('preserves an unresolved local URL instead of trusting a Home label', async () => {
    await item('sfdc_cms__route', 'Home', {
      activeViewId: 'home',
      configurationTags: [],
      pageAccess: 'UseParent',
      routeType: 'home',
      urlPrefix: 'other',
    });
    const result = await scan();
    expect(result.errors).to.deep.equal([]);
    expect(result.dependencies).to.include(guard).and.not.include('DigitalExperience:site/Portal.sfdc_cms__route/Home');
  });
  it('binds by the actual URL prefix and keeps the opaque configuration guard', async () => {
    await item('sfdc_cms__route', 'ActualRoot', {
      activeViewId: 'home',
      configurationTags: [],
      pageAccess: 'UseParent',
      routeType: 'home',
      urlPrefix: '',
    });
    const result = await scan();
    expect(result.dependencies)
      .to.include('DigitalExperience:site/Portal.sfdc_cms__route/ActualRoot')
      .and.not.include(guard);
    expect(result.dependencies).to.include(
      'DigitalExperienceContentConfiguration:site%2FPortal.sfdc_cms__mobilePublisherConfig%2Fmobile'
    );
    expect((await scan((file) => file.includes('sfdc_cms__route'))).dependencies).to.include(guard);
  });
  it('does not choose between two routes for the same workspace URL', async () => {
    for (const name of ['First', 'Second'])
      await item('sfdc_cms__route', name, {
        activeViewId: 'home',
        configurationTags: [],
        pageAccess: 'UseParent',
        routeType: 'home',
        urlPrefix: '',
      });
    const result = await scan();
    expect(result.errors).to.have.length(1);
    expect(result.dependencies).to.include(guard);
  });

  it('does not satisfy navigation from another workspace root route', async () => {
    const other = 'digitalExperiences/site/Other';
    await write(
      `${other}/Other.digitalExperience-meta.xml`,
      '<DigitalExperienceBundle><label>Other</label></DigitalExperienceBundle>'
    );
    await write(
      `${other}/sfdc_cms__route/Home/_meta.json`,
      JSON.stringify({ type: 'sfdc_cms__route', apiName: 'Home', path: '' })
    );
    await write(
      `${other}/sfdc_cms__route/Home/content.json`,
      JSON.stringify({
        type: 'sfdc_cms__route',
        contentBody: {
          activeViewId: 'home',
          urlPrefix: '',
          configurationTags: [],
          pageAccess: 'UseParent',
          routeType: 'home',
        },
      })
    );
    expect((await scan()).dependencies).to.include(guard);
  });

  it('extracts local URL paths without treating external navigation as local routes', () => {
    const json = JSON.stringify({
      type: 'sfdc_cms__mobilePublisherConfig',
      contentBody: {
        nativeTabMenu: {
          menuItems: [
            { targetUrl: '/home?mode=small#top' },
            { targetUrl: '/home' },
            { targetUrl: 'https://example.com/home' },
            { targetUrl: '//example.com/home' },
          ],
        },
      },
    });
    expect(parseDigitalMobileRoutePaths(json)).to.deep.equal(['/home']);
  });
});
