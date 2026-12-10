import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect } from 'chai';
import { describe, it, beforeEach, afterEach } from 'mocha';
import { scanDigitalExperiences } from '../../../src/services/scanners/digital-experience-scanner.js';
import { DependencyGraphBuilder } from '../../../src/dependencies/dependency-graph-builder.js';
import {
  nativePageCandidates,
  NativePageReferenceProvider,
} from '../../../src/deployment/native-page-reference-provider.js';
import { readDigitalContentSnapshot, digitalContentDigest } from '../../../src/utils/digital-content-snapshot.js';
import { createNativePageValidator, acceptedNativePages } from '../../../src/deployment/native-page-validation.js';
import { resolveAnalysisReferences } from '../../../src/analysis/reference-resolution-service.js';

describe('Native Digital Experience content validation', () => {
  let root: string;
  let file: string;
  const target = { orgId: '00D000000000001AAA', principal: '005000000000001AAA', apiVersion: '67.0' };
  const nodeId = 'DigitalExperience:site/Portal.sfdc_cms__view/Home';
  const guard = 'DigitalExperienceContentConfiguration:site%2FPortal.sfdc_cms__view%2FHome';
  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'native-content-test-'));
    const workspace = path.join(root, 'digitalExperiences/site/Portal');
    file = path.join(workspace, 'sfdc_cms__view/Home/_meta.json');
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(
      path.join(workspace, 'Portal.digitalExperience-meta.xml'),
      '<DigitalExperienceBundle><label>Portal</label></DigitalExperienceBundle>'
    );
    await writeFile(file, JSON.stringify({ apiName: 'Home', type: 'sfdc_cms__view', path: 'views' }));
    await writeFile(
      path.join(path.dirname(file), 'content.json'),
      JSON.stringify({
        type: 'sfdc_cms__view',
        title: 'Home',
        contentBody: {
          component: {
            type: 'component',
            definition: 'community_layout:sldsFlexibleLayout',
            children: [{ type: 'region', children: [{ type: 'component', definition: 'c:localPanel' }] }],
          },
          dataProviders: [],
          themeLayoutType: 'Inner',
          viewType: 'home',
        },
      })
    );
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });
  async function analysis() {
    const errors: string[] = [];
    const components = await scanDigitalExperiences(root, errors, () => false);
    expect(errors).to.deep.equal([]);
    const builder = new DependencyGraphBuilder();
    builder.addComponents(components);
    return builder.build();
  }

  it('selects only consumer configuration and namespaced components, preserving local prerequisites', async () => {
    const result = await analysis();
    const candidate = nativePageCandidates(result).find((c) => `${c.component.type}:${c.component.name}` === nodeId);
    expect(candidate?.references).to.have.members([guard, 'ExperienceComponent:community_layout%3AsldsFlexibleLayout']);
    expect([...result.graph.get(nodeId)!])
      .to.include('LightningComponentBundle:localPanel')
      .and.include('DigitalExperienceAppPage:site%2FPortal');
  });

  it('invalidates proof when content, descriptor, workspace or resource inventory changes', async () => {
    const original = await readDigitalContentSnapshot(file);
    const digest = digitalContentDigest(original);
    for (const key of ['content', 'descriptor', 'workspaceXml'] as const)
      expect(digitalContentDigest({ ...original, [key]: original[key] + ' ' })).not.to.equal(digest);
    const candidates = nativePageCandidates(await analysis());
    const provider = new NativePageReferenceProvider(
      candidates,
      { resolve: async () => ({ target, observations: [] }) },
      async () => ({ jobId: 'job', succeeded: true })
    );
    await provider.resolve([guard], 'org', '67.0');
    await writeFile(path.join(path.dirname(file), 'variant.json'), '{}');
    let error: unknown;
    try {
      await provider.assertSourcesUnchanged();
    } catch (caught) {
      error = caught;
    }
    expect(error).to.be.instanceOf(Error);
  });

  it('writes exact existing content and workspace files and requires their native success', async () => {
    const snapshot = await readDigitalContentSnapshot(file);
    const identities = [
      { name: 'site/Portal', type: 'DigitalExperienceBundle' as const },
      { name: nodeId.slice('DigitalExperience:'.length), type: 'DigitalExperience' as const },
    ];
    const result = {
      id: 'job',
      status: 'Succeeded',
      done: true,
      checkOnly: true,
      createdBy: target.principal,
      numberComponentErrors: 0,
      details: {
        componentSuccesses: identities.map(({ name, type }) => ({
          fullName: name,
          componentType: type,
          created: false,
          success: true,
        })),
      },
    };
    const validate = createNativePageValidator(async (args) => {
      expect(args).to.include('--dry-run');
      const source = path.join(args[args.indexOf('--source-dir') + 1], 'main/default/digitalExperiences/site/Portal');
      expect(await readFile(path.join(source, 'sfdc_cms__view/Home/_meta.json'), 'utf8')).to.equal(snapshot.descriptor);
      expect(await readFile(path.join(source, 'sfdc_cms__view/Home/content.json'), 'utf8')).to.equal(snapshot.content);
      expect(await readFile(path.join(source, 'Portal.digitalExperience-meta.xml'), 'utf8')).to.equal(
        snapshot.workspaceXml
      );
      return JSON.stringify({ status: 0, result });
    });
    expect(
      await validate([{ nodeId, xml: snapshot.descriptor, digitalContent: snapshot }], 'org', target)
    ).to.deep.equal({ jobId: 'job', succeeded: true });
    expect(acceptedNativePages(result, identities, target.principal)).to.equal(true);
    expect(
      acceptedNativePages(
        { ...result, details: { componentSuccesses: result.details.componentSuccesses.slice(0, 1) } },
        identities,
        target.principal
      )
    ).to.equal(false);
    expect(
      acceptedNativePages(
        {
          ...result,
          details: {
            componentSuccesses: result.details.componentSuccesses.map((success) => ({ ...success, created: true })),
          },
        },
        identities,
        target.principal
      )
    ).to.equal(false);
  });

  it('resolves only the validated consumer while preserving workspace, app and local LWC edges', async () => {
    const source = await analysis();
    source.graph.set('ApexClass:OtherConsumer', new Set([guard]));
    const provider = new NativePageReferenceProvider(
      nativePageCandidates(source),
      {
        resolve: async (references) => ({
          target,
          observations: references.map((reference) => ({ reference, status: 'target-unknown', reason: 'unverified' })),
        }),
      },
      async () => ({ succeeded: true, jobId: 'job' })
    );
    const resolved = await resolveAnalysisReferences(source, { targetOrg: 'org', apiVersion: '67.0', provider });
    expect([...resolved.executionGraph!.get(nodeId)!]).to.have.members([
      'DigitalExperienceBundle:site/Portal',
      'DigitalExperienceAppPage:site%2FPortal',
      'LightningComponentBundle:localPanel',
    ]);
    expect([...resolved.executionGraph!.get('ApexClass:OtherConsumer')!]).to.deep.equal([guard]);
  });

  it('retains unsupported configuration for data providers and unknown structural references', async () => {
    const contentPath = path.join(path.dirname(file), 'content.json');
    const original = JSON.parse(await readFile(contentPath, 'utf8')) as {
      contentBody: { dataProviders: unknown[]; future?: string };
    };
    for (const body of [
      { ...original.contentBody, dataProviders: [{ definition: 'c:provider' }] },
      { ...original.contentBody, future: 'Other' },
    ]) {
      await writeFile(contentPath, JSON.stringify({ ...original, contentBody: body }));
      expect(
        nativePageCandidates(await analysis()).some((candidate) => candidate.component.type === 'DigitalExperience')
      ).to.equal(false);
    }
  });
});
