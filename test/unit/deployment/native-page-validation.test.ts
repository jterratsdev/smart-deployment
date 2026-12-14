import { mkdtemp, readFile, writeFile, readdir, rm, access } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import { expect } from 'chai';
import { afterEach, beforeEach, describe, it } from 'mocha';
import { createNativePageValidator, acceptedNativePages } from '../../../src/deployment/native-page-validation.js';
import {
  NativePageReferenceProvider,
  nativePageCandidates,
} from '../../../src/deployment/native-page-reference-provider.js';
import { DependencyGraphBuilder } from '../../../src/dependencies/dependency-graph-builder.js';
import type { MetadataComponent } from '../../../src/types/metadata.js';
import type { ReferenceResolutionProvider } from '../../../src/types/reference-resolution.js';
import { resolveAnalysisReferences } from '../../../src/analysis/reference-resolution-service.js';
import { nativePageArtifact } from '../../../src/deployment/native-page-artifacts.js';

const target = { orgId: '00D000000000001AAA', principal: '005000000000001AAA', apiVersion: '67.0' };
const now = Date.parse('2026-12-08T00:00:00.000Z');
const result = (names: string[]) => ({
  id: 'job',
  status: 'Succeeded',
  checkOnly: true,
  done: true,
  createdBy: target.principal.slice(0, 15),
  numberComponentErrors: 0,
  details: {
    componentSuccesses: names.map((fullName) => ({
      fullName,
      componentType: 'FlexiPage',
      created: true,
      success: true,
    })),
  },
});

describe('Native page validation boundary', () => {
  it('preserves User ownership for temporary layout validation', () => {
    const artifact = nativePageArtifact({ nodeId: 'Layout:User-User Layout', xml: '<Layout/>' }, 'a'.repeat(24));
    const name = `User-SDValidation_${'a'.repeat(24)}`;
    expect(artifact).to.deep.equal({
      name,
      type: 'Layout',
      xml: '<Layout/>',
      relativePath: path.join('main', 'default', 'layouts', `${name}.layout-meta.xml`),
    });
  });

  it('preserves Case ownership for temporary layout validation', () => {
    const artifact = nativePageArtifact({ nodeId: 'Layout:Case-Support', xml: '<Layout/>' }, 'a'.repeat(24));
    expect(artifact.name).to.equal(`Case-SDValidation_${'a'.repeat(24)}`);
    expect(artifact.type).to.equal('Layout');
  });

  it('preserves Custom Metadata layout ownership and requires the exact native type and identity', async () => {
    const xml = '<Layout><layoutSections/></Layout>';
    const validate = createNativePageValidator(async (args) => {
      const folder = path.join(args[args.indexOf('--source-dir') + 1], 'main', 'default', 'layouts');
      const files = await readdir(folder);
      expect(files).to.have.length(1);
      expect(files[0]).to.match(/^Config__mdt-SDValidation_[a-f0-9]{24}\.layout-meta\.xml$/);
      expect(await readFile(path.join(folder, files[0]), 'utf8')).to.equal(xml);
      const name = files[0].replace('.layout-meta.xml', '');
      const native = result([name]);
      const expected = [{ name, type: 'Layout' as const }];
      expect(acceptedNativePages(native, expected, target.principal)).to.equal(false);
      native.details.componentSuccesses[0].componentType = 'Layout';
      expect(acceptedNativePages(native, [{ name: `Other__mdt-${name}`, type: 'Layout' }], target.principal)).to.equal(
        false
      );
      return JSON.stringify({ status: 0, result: native });
    });
    expect((await validate([{ nodeId: 'Layout:Config__mdt-Configuration', xml }], 'org', target)).succeeded).to.equal(
      true
    );
  });

  it('rejects unsupported owners and unsafe temporary identity tokens', () => {
    for (const nodeId of ['Layout:Account/Bad-Layout', 'Layout:../Config__mdt-Layout', 'ApexClass:Example'])
      expect(() => nativePageArtifact({ nodeId, xml: '' }, 'a'.repeat(24))).to.throw('Unsupported');
    expect(() => nativePageArtifact({ nodeId: 'Layout:Config__mdt-Layout', xml: '' }, '../unsafe')).to.throw('token');
  });

  it('uses a temporary project, exact XML, new names, argument arrays and checkOnly without tests', async () => {
    let directory = '';
    const xml = '<FlexiPage><masterLabel>Original</masterLabel></FlexiPage>';
    const validate = createNativePageValidator(async (args, cwd) => {
      directory = cwd;
      expect(args).to.include('--dry-run').and.include('NoTestRun').and.include('67.0');
      expect(args[args.indexOf('--target-org') + 1]).to.equal('alias with spaces');
      const folder = path.join(args[args.indexOf('--source-dir') + 1], 'main', 'default', 'flexipages');
      const files = await readdir(folder);
      expect(files).to.have.length(1);
      expect(files[0]).not.to.equal('Original.flexipage-meta.xml');
      expect(await readFile(path.join(folder, files[0]), 'utf8')).to.equal(xml);
      return JSON.stringify({ status: 0, result: result(files.map((f) => f.replace('.flexipage-meta.xml', ''))) });
    });
    expect(await validate([{ nodeId: 'FlexiPage:Original', xml }], 'alias with spaces', target)).to.deep.equal({
      jobId: 'job',
      succeeded: true,
    });
    let exists = true;
    try {
      await access(directory);
    } catch {
      exists = false;
    }
    expect(exists).to.equal(false);
  });

  it('rejects partial, unchanged, wrong-principal and non-validation results', () => {
    for (const change of [
      { status: 'Failed' },
      { checkOnly: false },
      { done: false },
      { createdBy: '005000000000002' },
      { numberComponentErrors: 1 },
      { details: { componentSuccesses: [] } },
      {
        details: {
          componentSuccesses: [{ fullName: 'Page', componentType: 'FlexiPage', created: false, success: true }],
        },
      },
    ])
      expect(
        acceptedNativePages({ ...result(['Page']), ...change }, [{ name: 'Page', type: 'FlexiPage' }], target.principal)
      ).to.equal(false);
  });

  it('returns explicit failure for command and malformed response errors', async () => {
    const failed = createNativePageValidator(async () => {
      throw new Error('unavailable');
    });
    const malformed = createNativePageValidator(async () => 'not JSON');
    expect((await failed([], 'org', target)).succeeded).to.equal(false);
    expect((await malformed([], 'org', target)).succeeded).to.equal(false);
  });
});

describe('Native page reference provider', () => {
  let directory: string;
  let page: MetadataComponent;
  const reference = 'forceChatter:recordFeedContainer';
  const base: ReferenceResolutionProvider = {
    resolve: async (references) => ({
      target,
      observations: references.map((symbol) => ({ reference: symbol, status: 'target-unknown', reason: 'unverified' })),
    }),
  };
  beforeEach(async () => {
    directory = await mkdtemp(path.join(os.tmpdir(), 'sd-page-provider-'));
    const xml = '<FlexiPage><masterLabel>Page</masterLabel></FlexiPage>';
    const filePath = path.join(directory, 'Page.flexipage-meta.xml');
    await writeFile(filePath, xml);
    page = {
      name: 'Page',
      type: 'FlexiPage',
      filePath,
      sourceDigest: createHash('sha256').update(xml).digest('hex'),
      dependencies: new Set([reference, 'CustomField:Account.Required__c']),
      dependents: new Set(),
      priorityBoost: 0,
      dependencyDetails: [
        { nodeId: reference, source: 'parser', kind: 'hard', relation: 'page-component' },
        { nodeId: 'CustomField:Account.Required__c', source: 'parser', kind: 'hard' },
      ],
    };
  });
  afterEach(async () => rm(directory, { recursive: true, force: true }));
  const analysis = (component: MetadataComponent) => {
    const builder = new DependencyGraphBuilder();
    builder.addComponent(component);
    return builder.build();
  };

  it('projects verified symbols only for the validated page and leaves field prerequisites intact', async () => {
    const input = analysis(page);
    const provider = new NativePageReferenceProvider(nativePageCandidates(input), base, async () => ({
      succeeded: true,
      jobId: 'job',
    }));
    const resolved = await resolveAnalysisReferences(input, { targetOrg: 'org', apiVersion: '67.0', provider });
    expect([...resolved.executionGraph!.get('FlexiPage:Page')!]).to.deep.equal(['CustomField:Account.Required__c']);
    expect(input.graph.get('FlexiPage:Page')?.has(reference)).to.equal(true);
  });

  it('reuses only fresh evidence for the same target and revalidates after expiry', async () => {
    let clock = now;
    let calls = 0;
    const provider = new NativePageReferenceProvider(
      nativePageCandidates(analysis(page)),
      base,
      async () => {
        calls++;
        return { succeeded: true, jobId: 'job' };
      },
      () => clock
    );
    await provider.resolve([reference], 'org', '67.0');
    await provider.resolve([reference], 'org', '67.0');
    expect(calls).to.equal(1);
    clock += 300_000;
    await provider.resolve([reference], 'org', '67.0');
    expect(calls).to.equal(2);
  });

  it('rejects source changes before using or refreshing proof', async () => {
    const provider = new NativePageReferenceProvider(nativePageCandidates(analysis(page)), base, async () => ({
      succeeded: true,
      jobId: 'job',
    }));
    await provider.resolve([reference], 'org', '67.0');
    await writeFile(page.filePath, '<FlexiPage/>');
    let message = '';
    try {
      await provider.assertSourcesUnchanged();
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).to.include('source changed');
  });

  it('never resolves failed validation or custom local bundle identities', async () => {
    page.dependencyDetails!.push({
      nodeId: 'LightningComponent:c:Missing',
      source: 'parser',
      kind: 'hard',
      relation: 'page-component',
    });
    page.dependencies.add('LightningComponent:c:Missing');
    const candidates = nativePageCandidates(analysis(page));
    expect(candidates[0].references).to.deep.equal([reference]);
    const provider = new NativePageReferenceProvider(candidates, base, async () => ({ succeeded: false }));
    expect(
      (await provider.resolve([reference], 'org', '67.0')).observations.every((o) => o.status === 'target-unknown')
    ).to.equal(true);
  });
});
