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

describe('Digital Experience branding native admission', () => {
  let root: string;
  const workspace = 'digitalExperiences/site/Portal';
  const type = 'sfdc_cms__brandingSet';
  const name = `site/Portal.${type}/Brand`;
  const body = {
    brandingSetType: 'APP',
    definitionName: 'talon-template-byo:branding',
    values: {
      BackgroundColor: '#ffffff',
      FormElementCheckboxBackgroundColorChecked: 'var(--dxp-s-form-checkbox-color-background)',
      FormElementCheckboxBorderColorChecked: 'var(--dxp-s-form-checkbox-color-border)',
      BaseFont: 'var(--dxp-g-root-font-family)',
      BaseFontSize: '1rem',
      BodyFontStyle: 'normal',
      BodyFontWeight: '400',
      BodyLineHeight: '1.5',
      BodyTextDecoration: 'none',
      TertiaryButtonColor: 'rgba(0,0,0,0)',
      SiteLogo: '',
      _SiteLogoUrl: '',
    },
  };
  async function write(file: string, value: string) {
    await mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await writeFile(path.join(root, file), value);
  }
  async function scan(contentBody: unknown = body) {
    await write(`${workspace}/${type}/Brand/content.json`, JSON.stringify({ type, title: 'Brand', contentBody }));
    const errors: string[] = [];
    const components = await scanDigitalExperiences(root, errors, () => false);
    expect(errors).to.deep.equal([]);
    return { components, brand: components.find((c) => c.name === name)! };
  }
  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'branding-scan-'));
    await write(
      `${workspace}/Portal.digitalExperience-meta.xml`,
      '<DigitalExperienceBundle><label>Portal</label></DigitalExperienceBundle>'
    );
    await write(`${workspace}/${type}/Brand/_meta.json`, JSON.stringify({ type, apiName: 'Brand', path: '' }));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('requires native proof for scalar branding and keeps the workspace prerequisite', async () => {
    const { components, brand } = await scan();
    expect(brand.sourceDigest).to.match(/^[a-f0-9]{64}$/);
    const builder = new DependencyGraphBuilder();
    builder.addComponents(components);
    const analysis = builder.build();
    const provider = new NativePageReferenceProvider(
      nativePageCandidates(analysis),
      {
        resolve: async (references) => ({
          target: { orgId: '00D000000000001AAA', principal: '005000000000001AAA', apiVersion: '67.0' },
          observations: references.map((reference) => ({ reference, status: 'target-unknown', reason: 'unverified' })),
        }),
      },
      async () => ({ succeeded: true, jobId: 'job' })
    );
    const resolved = await resolveAnalysisReferences(analysis, { targetOrg: 'org', apiVersion: '67.0', provider });
    expect([...resolved.executionGraph!.get(`DigitalExperience:${name}`)!]).to.have.members([
      'DigitalExperienceBundle:site/Portal',
    ]);
  });

  for (const values of [
    { SiteLogo: 'SomeAsset' },
    { _SiteLogoUrl: '/resource/Logo' },
    { BackgroundColor: 'url(/resource/Image)' },
    { BaseFont: 'var(--custom-font)' },
    { BackgroundColor: 'var(--dxp-g-root, url(image))' },
    { BackgroundColor: '\\75rl(image)' },
    { UnknownReference: 'Other' },
    { BaseFontSize: { ref: 'Other' } },
  ])
    it(`keeps reference-bearing or unsupported values guarded: ${JSON.stringify(values)}`, async () => {
      expect((await scan({ ...body, values: { ...body.values, ...values } })).brand.sourceDigest).to.equal(undefined);
    });

  it('keeps custom definitions and extra resources guarded', async () => {
    expect((await scan({ ...body, definitionName: 'c:branding' })).brand.sourceDigest).to.equal(undefined);
    await write(`${workspace}/${type}/Brand/extra.json`, '{}');
    expect((await scan()).brand.sourceDigest).to.equal(undefined);
  });
});
