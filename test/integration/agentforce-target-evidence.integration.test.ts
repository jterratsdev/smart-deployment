import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { expect } from 'chai';
import { afterEach, describe, it } from 'mocha';
import { MetadataScannerService } from '../../src/services/metadata-scanner-service.js';
import { WaveBuilder } from '../../src/waves/wave-builder.js';
import { SfTargetReferenceProvider } from '../../src/deployment/sf-target-reference-provider.js';
import { buildExecutionProjection } from '../../src/dependencies/reference-resolution.js';
import { AGENTFORCE_FIXTURE_API_VERSIONS, agentforceProjectFiles } from '../fixtures/agentforce-project.js';

describe('Synthetic Agentforce target evidence integration (not org API certification)', () => {
  const projects: string[] = [];
  afterEach(async () => {
    await Promise.all(projects.splice(0).map((project) => fs.rm(project, { recursive: true, force: true })));
  });

  for (const apiVersion of AGENTFORCE_FIXTURE_API_VERSIONS) {
    it(`preserves local prerequisites and resolves only observed external targets at API ${apiVersion}`, async () => {
      const project = await fs.mkdtemp(path.join(os.tmpdir(), 'smart-deployment-agentforce-evidence-'));
      projects.push(project);
      await Promise.all(
        Object.entries(agentforceProjectFiles(apiVersion)).map(async ([relative, content]) => {
          const file = path.join(project, relative);
          await fs.mkdir(path.dirname(file), { recursive: true });
          await fs.writeFile(file, content, 'utf8');
        })
      );
      const scan = await new MetadataScannerService().scan({ sourcePath: project });
      const graph = scan.dependencyResult.graph;
      expect([...graph.get('AiAuthoringBundle:SupportAgent')!]).to.include.members([
        'ApexClass:SupportAction',
        'Flow:SupportFlow',
        'GenAiPromptTemplate:SupportPrompt',
        'AiAuthoringBundle:ExternalSpecialist',
      ]);
      expect([...graph.get('Flow:SupportFlow')!]).to.include('ApexClass:SupportAction');
      const observedAt = '2026-11-24T00:00:00.000Z';
      const versions: string[] = [];
      const provider = new SfTargetReferenceProvider({
        now: () => observedAt,
        connect: async (_target, version) => {
          versions.push(version);
          return {
            identity: async () => ({ orgId: 'fixture-org', principal: 'fixture-user' }),
            describe: async (name) => ({ name, fields: [] }),
            tabs: async () => [],
            matchingRules: async () => ({ records: [], done: true }),
            listMetadata: async (type) =>
              type === 'AiAuthoringBundle' ? [{ type, fullName: 'ExternalSpecialist' }] : [],
          };
        },
      });
      const report = await provider.resolve(['AiAuthoringBundle:ExternalSpecialist'], 'fixture', apiVersion);
      expect(versions).to.deep.equal([apiVersion]);
      const projection = buildExecutionProjection(graph, report, { target: report.target, now: observedAt });
      expect(
        projection.graph.get('AiAuthoringBundle:SupportAgent')?.has('AiAuthoringBundle:ExternalSpecialist')
      ).to.equal(false);
      expect(graph.get('AiAuthoringBundle:SupportAgent')?.has('AiAuthoringBundle:ExternalSpecialist')).to.equal(true);
      const builder = new WaveBuilder();
      const first = builder.generateWaves(projection.graph);
      expect(first.unplacedComponents).to.deep.equal([]);
      expect(builder.generateWaves(projection.graph).waves).to.deep.equal(first.waves);
      expect(builder.getComponentWave(first, 'ApexClass:SupportAction')).to.be.lessThan(
        builder.getComponentWave(first, 'Flow:SupportFlow')!
      );
      expect(builder.getComponentWave(first, 'Flow:SupportFlow')).to.be.lessThan(
        builder.getComponentWave(first, 'AiAuthoringBundle:SupportAgent')!
      );
      expect(builder.getComponentWave(first, 'GenAiPromptTemplate:SupportPrompt')).to.be.lessThan(
        builder.getComponentWave(first, 'AiAuthoringBundle:SupportAgent')!
      );
      const stale = buildExecutionProjection(graph, report, { target: report.target, now: '2026-11-24T01:00:00.000Z' });
      expect(stale.graph.get('AiAuthoringBundle:SupportAgent')?.has('AiAuthoringBundle:ExternalSpecialist')).to.equal(
        true
      );
      const otherOrg = buildExecutionProjection(graph, report, {
        target: { ...report.target!, orgId: 'another-org' },
        now: observedAt,
      });
      expect(
        otherOrg.graph.get('AiAuthoringBundle:SupportAgent')?.has('AiAuthoringBundle:ExternalSpecialist')
      ).to.equal(true);
    });
  }
});
