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

describe('Digital Experience language settings', () => {
  let root: string;
  const workspace = 'digitalExperiences/site/Portal';
  const type = 'sfdc_cms__languageSettings';
  const name = `site/Portal.${type}/languages`;
  const language = { locale: 'en_US', label: 'English', isActive: true, isAuthoringOnly: false };
  const body = { languages: [language], defaultLocale: 'en_US' };
  async function write(file: string, value: string) {
    await mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await writeFile(path.join(root, file), value);
  }
  async function scan(contentBody: unknown = body) {
    await write(
      `${workspace}/${type}/languages/content.json`,
      JSON.stringify({ type, title: 'Languages', contentBody })
    );
    const errors: string[] = [];
    const components = await scanDigitalExperiences(root, errors, () => false);
    expect(errors).to.deep.equal([]);
    return { components, language: components.find((c) => c.name === name)! };
  }
  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'language-scan-'));
    await write(
      `${workspace}/Portal.digitalExperience-meta.xml`,
      '<DigitalExperienceBundle><label>Portal</label></DigitalExperienceBundle>'
    );
    await write(`${workspace}/${type}/languages/_meta.json`, JSON.stringify({ type, apiName: 'languages', path: '' }));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  for (const succeeded of [false, true])
    it(`requires successful native proof and retains the workspace prerequisite: ${succeeded}`, async () => {
      const result = await scan();
      expect(result.language.sourceDigest).to.match(/^[a-f0-9]{64}$/);
      const builder = new DependencyGraphBuilder();
      builder.addComponents(result.components);
      const analysis = builder.build();
      const base = {
        resolve: async (references: string[]) => ({
          target: { orgId: '00D000000000001AAA', principal: '005000000000001AAA', apiVersion: '67.0' },
          observations: references.map((reference) => ({
            reference,
            status: 'target-unknown' as const,
            reason: 'unverified',
          })),
        }),
      };
      const provider = new NativePageReferenceProvider(nativePageCandidates(analysis), base, async () => ({
        succeeded,
        jobId: 'job',
      }));
      const resolved = await resolveAnalysisReferences(analysis, { targetOrg: 'org', apiVersion: '67.0', provider });
      const dependencies = [...resolved.executionGraph!.get(`DigitalExperience:${name}`)!];
      expect(dependencies).to.include('DigitalExperienceBundle:site/Portal');
      expect(dependencies.includes(`DigitalExperienceContentConfiguration:${encodeURIComponent(name)}`)).to.equal(
        !succeeded
      );
    });
  for (const contentBody of [
    { ...body, unknownReference: 'Other' },
    { ...body, languages: [{ ...language, translationRef: 'Other' }] },
    { ...body, languages: [{ ...language, isActive: 'true' }] },
    { ...body, languages: null },
    { ...body, defaultLocale: { ref: 'Other' } },
  ])
    it(`keeps unsupported settings guarded: ${JSON.stringify(contentBody)}`, async () => {
      expect((await scan(contentBody)).language.sourceDigest).to.equal(undefined);
    });
  it('does not admit parent variants or extra files', async () => {
    await write(
      `${workspace}/${type}/languages/_meta.json`,
      JSON.stringify({ type, apiName: 'languages', path: '', parent: 'Other' })
    );
    expect((await scan()).language.sourceDigest).to.equal(undefined);
    await write(`${workspace}/${type}/languages/_meta.json`, JSON.stringify({ type, apiName: 'languages', path: '' }));
    await write(`${workspace}/${type}/languages/variant.json`, '{}');
    expect((await scan()).language.sourceDigest).to.equal(undefined);
  });
});
