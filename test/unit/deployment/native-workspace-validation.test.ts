import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'mocha';
import { expect } from 'chai';
import { parseDigitalWorkspace } from '../../../src/parsers/digital-experience-parser.js';
import { nativePageArtifact } from '../../../src/deployment/native-page-artifacts.js';
import { acceptedNativePages, createNativePageValidator } from '../../../src/deployment/native-page-validation.js';
import {
  nativePageCandidates,
  NativePageReferenceProvider,
} from '../../../src/deployment/native-page-reference-provider.js';
import { DependencyGraphBuilder } from '../../../src/dependencies/dependency-graph-builder.js';
import { resolveAnalysisReferences } from '../../../src/analysis/reference-resolution-service.js';

const xml =
  '<DigitalExperienceBundle><label>Portal</label><digitalExperienceFolderShares/><modules><module><fullyQualifiedName>sfdc_cms__collection</fullyQualifiedName><status>ENABLED</status></module></modules></DigitalExperienceBundle>';
const target = { orgId: '00D000000000001AAA', principal: '005000000000001AAA', apiVersion: '67.0' };
const identity = { name: 'site/Portal', type: 'DigitalExperienceBundle' as const };
const reference = 'DigitalExperienceWorkspaceConfiguration:site%2FPortal';

describe('Native existing site workspace validation', () => {
  it('retains the existing workspace identity and exact descriptor without copying content', async () => {
    const artifact = nativePageArtifact({ nodeId: 'DigitalExperienceBundle:site/Portal', xml }, 'a'.repeat(24));
    expect(artifact).to.deep.equal({
      ...identity,
      xml,
      relativePath: path.join(
        'main',
        'default',
        'digitalExperiences',
        'site',
        'Portal',
        'Portal.digitalExperience-meta.xml'
      ),
    });
    const validate = createNativePageValidator(async (args) => {
      expect(args).to.include('--dry-run');
      expect(await readFile(path.join(args[args.indexOf('--source-dir') + 1], artifact.relativePath), 'utf8')).to.equal(
        xml
      );
      return JSON.stringify({
        status: 0,
        result: {
          id: 'job',
          status: 'Succeeded',
          done: true,
          checkOnly: true,
          createdBy: target.principal,
          numberComponentErrors: 0,
          details: {
            componentSuccesses: [
              { fullName: identity.name, componentType: identity.type, created: false, success: true },
            ],
          },
        },
      });
    });
    expect(
      (await validate([{ nodeId: 'DigitalExperienceBundle:site/Portal', xml }], 'org', target)).succeeded
    ).to.equal(true);
  });

  it('requires exact existing identity and complete checkOnly success', () => {
    const result = {
      id: 'job',
      status: 'Succeeded',
      done: true,
      checkOnly: true,
      createdBy: target.principal,
      numberComponentErrors: 0,
      details: {
        componentSuccesses: [{ fullName: identity.name, componentType: identity.type, created: false, success: true }],
      },
    };
    expect(acceptedNativePages(result, [identity], target.principal)).to.equal(true);
    for (const change of [{ fullName: 'site/Other' }, { created: true }, { success: false }])
      expect(
        acceptedNativePages(
          { ...result, details: { componentSuccesses: [{ ...result.details.componentSuccesses[0], ...change }] } },
          [identity],
          target.principal
        )
      ).to.equal(false);
    expect(acceptedNativePages({ ...result, numberComponentErrors: 1 }, [identity], target.principal)).to.equal(false);
  });

  for (const fragment of [
    '<futureReference>Other</futureReference>',
    '<digitalExperienceFolderShares><sharedWith>site/Other</sharedWith></digitalExperienceFolderShares>',
    '<modules><module><fullyQualifiedName>c__Custom</fullyQualifiedName><status>ENABLED</status></module></modules>',
  ])
    it(`retains guards for unsupported workspace configuration ${fragment}`, () => {
      expect(
        parseDigitalWorkspace(`<DigitalExperienceBundle><label>Portal</label>${fragment}</DigitalExperienceBundle>`)
          .isNativeValidationSupported
      ).to.equal(false);
    });

  it('resolves only the descriptor guard while preserving local config, content and other consumers', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'sd-workspace-test-'));
    try {
      const filePath = path.join(directory, 'Portal.digitalExperience-meta.xml');
      await writeFile(filePath, xml);
      const builder = new DependencyGraphBuilder();
      builder.addComponent({
        type: 'DigitalExperienceBundle',
        name: identity.name,
        filePath,
        sourceDigest: createHash('sha256').update(xml).digest('hex'),
        facts: { kind: 'digital-workspace', ...parseDigitalWorkspace(xml) },
        dependencies: new Set([
          reference,
          'DigitalExperienceConfig:Portal',
          'DigitalExperience:site/Portal.sfdc_cms__view/Home',
        ]),
        dependents: new Set(),
        priorityBoost: 0,
      });
      const analysis = builder.build();
      const candidates = nativePageCandidates(analysis);
      expect(candidates).to.have.length(1);
      expect(candidates[0].references).to.deep.equal([reference]);
      analysis.graph.set('ApexClass:OtherConsumer', new Set([reference]));
      const provider = new NativePageReferenceProvider(
        candidates,
        {
          resolve: async (references) => ({
            target,
            observations: references.map((item) => ({
              reference: item,
              status: 'target-unknown',
              reason: 'unverified',
            })),
          }),
        },
        async () => ({ succeeded: true, jobId: 'job' })
      );
      const resolved = await resolveAnalysisReferences(analysis, { targetOrg: 'org', apiVersion: '67.0', provider });
      expect([...resolved.executionGraph!.get('DigitalExperienceBundle:site/Portal')!]).to.have.members([
        'DigitalExperienceConfig:Portal',
        'DigitalExperience:site/Portal.sfdc_cms__view/Home',
      ]);
      expect([...resolved.executionGraph!.get('ApexClass:OtherConsumer')!]).to.deep.equal([reference]);
      await writeFile(filePath, xml.replace('Portal', 'Changed'));
      let error = '';
      try {
        await provider.assertSourcesUnchanged();
      } catch (cause) {
        error = (cause as Error).message;
      }
      expect(error).to.include('source changed');
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
