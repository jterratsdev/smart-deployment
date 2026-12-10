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
import { parseDigitalAppStyles, supportsNativeDigitalAppPage } from '../../../src/parsers/digital-app-page-parser.js';

const type = 'sfdc_cms__appPage';
const descriptor = { type, apiName: 'main', path: '' };
const body = {
  currentThemeId: 'Theme',
  templateName: 'talon-template-byo',
  isLockerServiceEnabled: true,
  isRelaxedCSPLevel: false,
  headMarkup:
    '<title>Site</title><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<link rel="stylesheet" href="{ basePath }/assets/styles/slds/system.css?{ versionKey }"/>' +
    '<link rel="stylesheet" href="{ styles/styles.css }"/><link rel="stylesheet" href="{ styles/print.css }" media="print"/>',
};
const content = { type, title: 'Main', contentBody: body };

describe('Digital app page style prerequisites', () => {
  let root: string;
  const workspace = 'digitalExperiences/site/Portal';
  const id = 'DigitalExperience:site/Portal.sfdc_cms__appPage/main';
  const styleGuard = 'DigitalExperienceStyle:site%2FPortal:styles.css';
  async function write(file: string, value: string) {
    await mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await writeFile(path.join(root, file), value);
  }
  async function style(apiName: string, title: string, site = workspace) {
    const folder = `${site}/sfdc_cms__styles/${apiName}`;
    await write(`${folder}/_meta.json`, JSON.stringify({ type: 'sfdc_cms__styles', apiName, path: '' }));
    await write(
      `${folder}/content.json`,
      JSON.stringify({
        type: 'sfdc_cms__styles',
        title,
        contentBody: {
          'sfdc_cms:media': { source: { type: 'file', ref: '0sN000000000001', size: 0, mimeType: 'text/css' } },
        },
      })
    );
    await write(`${folder}/${title}`, '');
  }
  async function scan(ignore: (file: string) => boolean = () => false) {
    const errors: string[] = [];
    const components = await scanDigitalExperiences(root, errors, ignore);
    const builder = new DependencyGraphBuilder();
    builder.addComponents(components);
    return { errors, components, analysis: builder.build() };
  }
  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'app-style-'));
    await write(
      `${workspace}/Portal.digitalExperience-meta.xml`,
      '<DigitalExperienceBundle><label>Portal</label></DigitalExperienceBundle>'
    );
    await write(`${workspace}/${type}/main/_meta.json`, JSON.stringify(descriptor));
    await write(`${workspace}/${type}/main/content.json`, JSON.stringify(content));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('preserves missing stylesheet prerequisites after native configuration proof', async () => {
    const { errors, analysis } = await scan();
    expect(errors).to.deep.equal([]);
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
    expect([...resolved.executionGraph!.get(id)!]).to.have.members([
      'DigitalExperienceBundle:site/Portal',
      'DigitalExperience:site/Portal.sfdc_cms__theme/Theme',
      styleGuard,
      'DigitalExperienceStyle:site%2FPortal:print.css',
    ]);
  });
  it('binds by filename rather than API name and preserves ignored styles', async () => {
    await style('UnrelatedApiName', 'styles.css');
    const result = await scan();
    expect(result.errors).to.deep.equal([]);
    expect([...result.analysis.graph.get(id)!])
      .to.include('DigitalExperience:site/Portal.sfdc_cms__styles/UnrelatedApiName')
      .and.not.include(styleGuard);
    expect([...(await scan((file) => file.includes('UnrelatedApiName'))).analysis.graph.get(id)!]).to.include(
      styleGuard
    );
  });
  it('does not pick among duplicate filenames', async () => {
    await style('First', 'styles.css');
    await style('Second', 'styles.css');
    const result = await scan();
    expect(result.errors).to.have.length(1);
    expect([...result.analysis.graph.get(id)!]).to.include(styleGuard);
  });
  it('does not bind styles from another workspace', async () => {
    const other = 'digitalExperiences/site/Other';
    await write(
      `${other}/Other.digitalExperience-meta.xml`,
      '<DigitalExperienceBundle><label>Other</label></DigitalExperienceBundle>'
    );
    await style('OtherStyle', 'styles.css', other);
    expect([...(await scan()).analysis.graph.get(id)!]).to.include(styleGuard);
  });
});

describe('Digital app page head admission', () => {
  const supports = (headMarkup: string) =>
    supportsNativeDigitalAppPage(
      JSON.stringify(descriptor),
      JSON.stringify({ ...content, contentBody: { ...body, headMarkup } })
    );
  it('accepts bounded native assets and preserves exact local style references', () => {
    expect(supports(body.headMarkup)).to.equal(true);
    expect(parseDigitalAppStyles(JSON.stringify(content))).to.deep.equal(['styles.css', 'print.css']);
    expect(
      parseDigitalAppStyles(
        JSON.stringify({
          ...content,
          contentBody: {
            ...body,
            headMarkup: '<!--{ styles/unused.css }-->{ styles/styles.css }{ styles/styles.css }',
          },
        })
      )
    ).to.deep.equal(['styles.css']);
  });
  for (const markup of [
    '<script src="/resource/Script"></script>',
    '<style>@import "/resource/Style";</style>',
    '<link rel="stylesheet" href="/resource/Style"/>',
    '<link rel="stylesheet" href="https://example.com/style.css"/>',
    '<link rel="stylesheet" href="{ styles/../outside.css }"/>',
    '<link rel="stylesheet" href="{ styles/style.css }" onload="run()"/>',
    '<link rel="stylesheet" href="{ styles/style.css }" href="/resource/Other"/>',
    '<meta http-equiv="refresh" content="0;url=/somewhere">',
    '<link rel="stylesheet" href="&#123; styles/style.css &#125;"/>',
    '<div>{ styles/style.css }</div>',
    '<link rel="stylesheet" href="{ basePath }/assets/styles/../Other.css?{ versionKey }"/>',
  ])
    it(`guards unsupported markup: ${markup}`, () => {
      expect(supports(markup)).to.equal(false);
    });
});
