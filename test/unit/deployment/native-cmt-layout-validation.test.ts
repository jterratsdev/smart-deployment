import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { expect } from 'chai';
import { beforeEach, afterEach, describe, it } from 'mocha';
import { parseLayoutComponent } from '../../../src/services/scanners/experience-metadata-scanner.js';
import { DependencyGraphBuilder } from '../../../src/dependencies/dependency-graph-builder.js';
import {
  nativePageCandidates,
  NativePageReferenceProvider,
} from '../../../src/deployment/native-page-reference-provider.js';
import { resolveAnalysisReferences } from '../../../src/analysis/reference-resolution-service.js';
import type { MetadataComponent } from '../../../src/types/metadata.js';
import type { ReferenceResolutionProvider } from '../../../src/types/reference-resolution.js';

describe('Consumer-bound layout validation', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'sd-cmt-layout-test-'));
  });
  afterEach(async () => rm(root, { recursive: true, force: true }));
  const component = (
    type: MetadataComponent['type'],
    name: string,
    dependencies: string[] = []
  ): MetadataComponent => ({
    type,
    name,
    filePath: '',
    dependencies: new Set(dependencies),
    dependents: new Set(),
    priorityBoost: 0,
  });
  const layout = async (owner: string): Promise<MetadataComponent> => {
    const fields = [
      'IsProtected',
      'CreatedById',
      'LastModifiedById',
      'Local__c',
      'UnexpectedField',
      'ProfilePhotoId',
      'BannerPhotoId',
    ];
    const file = path.join(root, `${owner}-Configuration.layout-meta.xml`);
    await writeFile(
      file,
      `<Layout><layoutSections><label>Information</label><style>OneColumn</style><layoutColumns>${fields
        .map((field) => `<layoutItems><behavior>Readonly</behavior><field>${field}</field></layoutItems>`)
        .join('')}</layoutColumns></layoutSections></Layout>`
    );
    return (await parseLayoutComponent(file))!;
  };
  const base: ReferenceResolutionProvider = {
    resolve: async (references) => ({
      target: { orgId: 'org', principal: 'user', apiVersion: '67.0' },
      observations: references.map((reference) => ({
        reference,
        status: 'target-unknown',
        reason: 'Not exposed in Data API',
      })),
    }),
  };

  it('validates only layout UI fields and preserves local prerequisites and Apex field references', async () => {
    const page = await layout('Config__mdt');
    const builder = new DependencyGraphBuilder();
    builder.addComponent(page);
    builder.addComponent(component('CustomObject', 'Config__mdt'));
    builder.addComponent(component('CustomField', 'Config__mdt.Local__c'));
    builder.addComponent(component('ApexClass', 'Query', ['CustomField:Config__mdt.IsProtected']));
    const analysis = builder.build();
    const candidates = nativePageCandidates(analysis);
    expect(candidates).to.have.length(1);
    expect(candidates[0].references).to.have.members([
      'CustomField:Config__mdt.IsProtected',
      'CustomField:Config__mdt.CreatedById',
      'CustomField:Config__mdt.LastModifiedById',
      'CustomField:Config__mdt.UnexpectedField',
      'CustomField:Config__mdt.ProfilePhotoId',
      'CustomField:Config__mdt.BannerPhotoId',
    ]);
    const provider = new NativePageReferenceProvider(candidates, base, async (sources) => {
      expect(sources.map((source) => source.nodeId)).to.deep.equal(['Layout:Config__mdt-Configuration']);
      return { succeeded: true, jobId: 'job' };
    });
    const resolved = await resolveAnalysisReferences(analysis, { targetOrg: 'org', apiVersion: '67.0', provider });
    expect([...resolved.executionGraph!.get('Layout:Config__mdt-Configuration')!]).to.have.members([
      'CustomObject:Config__mdt',
      'CustomField:Config__mdt.Local__c',
    ]);
    expect(resolved.executionGraph!.get('ApexClass:Query')?.has('CustomField:Config__mdt.IsProtected')).to.equal(true);
    expect(analysis.graph.get('Layout:Config__mdt-Configuration')?.has('CustomField:Config__mdt.IsProtected')).to.equal(
      true
    );
  });

  it('requires native proof for the User photo layout field without resolving Apex or unrelated fields', async () => {
    const builder = new DependencyGraphBuilder();
    builder.addComponent(await layout('User'));
    builder.addComponent(
      component('ApexClass', 'Query', ['CustomField:User.ProfilePhotoId', 'CustomField:User.BannerPhotoId'])
    );
    const analysis = builder.build();
    const candidates = nativePageCandidates(analysis);
    expect(candidates.map((candidate) => candidate.references)).to.deep.equal([
      ['IsProtected', 'CreatedById', 'LastModifiedById', 'UnexpectedField', 'ProfilePhotoId', 'BannerPhotoId'].map(
        (name) => 'CustomField:User.' + name
      ),
    ]);
    await Promise.all(
      [false, true].map(async (succeeded) => {
        const provider = new NativePageReferenceProvider(candidates, base, async () => ({ succeeded, jobId: 'job' }));
        const resolved = await resolveAnalysisReferences(analysis, { targetOrg: 'org', apiVersion: '67.0', provider });
        expect(
          resolved.executionGraph!.get('Layout:User-Configuration')!.has('CustomField:User.ProfilePhotoId')
        ).to.equal(!succeeded);
        expect(
          resolved.executionGraph!.get('Layout:User-Configuration')!.has('CustomField:User.BannerPhotoId')
        ).to.equal(!succeeded);
        expect(
          resolved.executionGraph!.get('Layout:User-Configuration')!.has('CustomField:User.UnexpectedField')
        ).to.equal(!succeeded);
        expect(resolved.executionGraph!.get('ApexClass:Query')!.has('CustomField:User.ProfilePhotoId')).to.equal(true);
        expect(resolved.executionGraph!.get('ApexClass:Query')!.has('CustomField:User.BannerPhotoId')).to.equal(true);
      })
    );
  });

  it('uses parsed owner fields on arbitrary objects, excluding injected, custom, scoped-out and undigested references', async () => {
    const ordinary = await layout('Account');
    ordinary.dependencies.add('CustomField:Account.Inferred');
    const missingDigest = await layout('Config__mdt');
    delete missingDigest.sourceDigest;
    const builder = new DependencyGraphBuilder();
    builder.addComponent(ordinary);
    builder.addComponent(missingDigest);
    const analysis = builder.build();
    analysis.scopeExcludedLocalReferences = ['CustomField:Account.CreatedById'];
    const candidates = nativePageCandidates(analysis);
    expect(candidates).to.have.length(1);
    expect(candidates[0].references).to.have.members(
      ['IsProtected', 'LastModifiedById', 'UnexpectedField', 'ProfilePhotoId', 'BannerPhotoId'].map(
        (name) => 'CustomField:Account.' + name
      )
    );
    const conflicting: ReferenceResolutionProvider = {
      resolve: async (refs, org, version) => {
        const report = await base.resolve(refs, org, version);
        report.observations.push({
          reference: 'CustomField:Account.UnexpectedField',
          status: 'ambiguous',
          reason: 'conflict',
        });
        return report;
      },
    };
    const provider = new NativePageReferenceProvider(candidates, conflicting, async () => ({
      succeeded: true,
      jobId: 'job',
    }));
    const resolved = await resolveAnalysisReferences(analysis, { targetOrg: 'org', apiVersion: '67.0', provider });
    expect([...resolved.executionGraph!.get('Layout:Account-Configuration')!]).to.have.members([
      'CustomObject:Account',
      'CustomField:Account.Local__c',
      'CustomField:Account.Inferred',
      'CustomField:Account.CreatedById',
      'CustomField:Account.UnexpectedField',
    ]);
  });

  it('proves standard Case actions only for the exact layout while retaining local and unrelated actions', async () => {
    const file = path.join(root, 'Case-Support.layout-meta.xml');
    await writeFile(
      file,
      `<Layout><quickActionList>${['Case.CaseComment', 'Case.ChangeStatus', 'Case.Unknown', 'Other.Unknown']
        .map((name) => `<quickActionListItems><quickActionName>${name}</quickActionName></quickActionListItems>`)
        .join('')}</quickActionList></Layout>`
    );
    const builder = new DependencyGraphBuilder();
    builder.addComponent((await parseLayoutComponent(file))!);
    expect(nativePageCandidates(builder.build()).map((candidate) => candidate.references)).to.deep.equal([
      ['QuickAction:Case.CaseComment', 'QuickAction:Case.ChangeStatus', 'QuickAction:Case.Unknown'],
    ]);
    builder.addComponent(component('QuickAction', 'Case.ChangeStatus'));
    builder.addComponent(component('ApexClass', 'OtherConsumer', ['QuickAction:Case.CaseComment']));
    const analysis = builder.build();
    const candidates = nativePageCandidates(analysis);
    expect(candidates.map((candidate) => candidate.references)).to.deep.equal([
      ['QuickAction:Case.CaseComment', 'QuickAction:Case.Unknown'],
    ]);
    await Promise.all(
      [false, true].map(async (succeeded) => {
        const provider = new NativePageReferenceProvider(candidates, base, async () => ({ succeeded, jobId: 'job' }));
        const resolved = await resolveAnalysisReferences(analysis, { targetOrg: 'org', apiVersion: '67.0', provider });
        const dependencies = resolved.executionGraph!.get('Layout:Case-Support')!;
        expect(dependencies.has('QuickAction:Case.CaseComment')).to.equal(!succeeded);
        expect(dependencies.has('QuickAction:Case.ChangeStatus')).to.equal(true);
        expect(dependencies.has('QuickAction:Case.Unknown')).to.equal(!succeeded);
        expect(dependencies.has('QuickAction:Other.Unknown')).to.equal(true);
        expect(resolved.executionGraph!.get('ApexClass:OtherConsumer')!.has('QuickAction:Case.CaseComment')).to.equal(
          true
        );
      })
    );
  });
});
