import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { expect } from 'chai';
import { describe, it } from 'mocha';
import { DependencyGraphBuilder } from '../../../src/dependencies/dependency-graph-builder.js';
import { ProjectAnalysisService } from '../../../src/analysis/project-analysis-service.js';
import type { ScanOptions, ScanResult } from '../../../src/services/metadata-scanner-service.js';
import type { MetadataComponent } from '../../../src/types/metadata.js';

function buildScanResult(components: MetadataComponent[]): ScanResult {
  const graphBuilder = new DependencyGraphBuilder();
  graphBuilder.addComponents(components);

  return {
    projectRoot: '/tmp/project-analysis-service',
    apiVersion: '61.0',
    components,
    dependencyResult: graphBuilder.build(),
    errors: [],
    warnings: [],
    executionTime: 1,
  };
}

describe('ProjectAnalysisService', () => {
  it('binds schema loading to the requested org and scanner API version', async () => {
    const requests: string[][] = [];
    const service = new ProjectAnalysisService({
      loadSchemaObjectNames: async (target, api) => {
        requests.push([target, api]);
        return new Set(['AsyncApexJob']);
      },
      scanner: {
        scan: async (options: ScanOptions) => {
          expect(await options.loadSchemaObjectNames?.('66.0')).to.deep.equal(new Set(['AsyncApexJob']));
          return buildScanResult([]);
        },
      } as never,
    });
    await service.buildAnalysis({ targetOrg: 'intended-org' });
    expect(requests).to.deep.equal([['intended-org', '66.0']]);
  });
  it('keeps excluded local prerequisites blocked despite positive target evidence', async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'analysis-scope-'));
    try {
      await writeFile(
        path.join(projectRoot, 'scope.json'),
        JSON.stringify({ scope: { includedComponents: ['ApexClass:A'] } })
      );
      const scanResult = buildScanResult(
        ['A', 'B'].map((name) => ({
          type: 'ApexClass',
          name,
          filePath: path.join(projectRoot, `${name}.cls`),
          dependencies: new Set(name === 'A' ? ['ApexClass:B', 'CustomField:Account.Name'] : []),
          dependents: new Set<string>(),
          priorityBoost: 0,
        }))
      );
      scanResult.projectRoot = projectRoot;
      const requests: string[][] = [];
      const target = { orgId: 'org-one', principal: 'user-one', apiVersion: '61.0' };
      const service = new ProjectAnalysisService({
        scanner: { scan: async () => scanResult } as never,
        referenceProvider: {
          resolve: async (references) => {
            requests.push([...references]);
            return {
              target,
              observations: ['ApexClass:B', 'CustomField:Account.Name'].map((reference) => ({
                reference,
                status: 'target-present',
                reason: 'Present in target',
                evidence: {
                  ...target,
                  resolver: 'describe',
                  source: 'target-inventory',
                  observedAt: new Date().toISOString(),
                  completeness: 'positive-only',
                },
              })),
            };
          },
        },
      });

      const analysis = await service.buildAnalysis({
        targetOrg: 'alias',
        commitScope: { manifestPath: 'scope.json' },
      });
      const result = analysis.scanResult.dependencyResult;
      expect(analysis.commitScope?.includedComponents).to.deep.equal(['ApexClass:A']);
      expect(result.scopeExcludedLocalReferences).to.deep.equal(['ApexClass:B']);
      expect(requests).to.deep.equal([['CustomField:Account.Name']]);
      expect([...result.executionGraph!.get('ApexClass:A')!]).to.deep.equal(['ApexClass:B']);
      expect(result.graph.get('ApexClass:A')).to.include('ApexClass:B');
      expect(
        result.referenceResolutions?.observations.find((entry) => entry.reference === 'ApexClass:B')
      ).to.deep.include({ status: 'target-unknown' });
      expect(analysis.waveResult.unplacedComponents).to.include('ApexClass:A');
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it('schedules verified external references without erasing source edges', async () => {
    const scanResult = buildScanResult([
      {
        type: 'ApexClass',
        name: 'Consumer',
        filePath: '/tmp/Consumer.cls',
        dependencies: new Set(['CustomField:Account.Name']),
        dependents: new Set(),
        priorityBoost: 0,
      },
    ]);
    let calls = 0;
    const target = { orgId: 'org-one', principal: 'user-one', apiVersion: '61.0' };
    const service = new ProjectAnalysisService({
      scanner: { scan: async () => scanResult } as never,
      referenceProvider: {
        resolve: async () => {
          calls++;
          return {
            target,
            observations: [
              {
                reference: 'CustomField:Account.Name',
                status: 'target-present',
                reason: 'Target describe',
                evidence: {
                  ...target,
                  resolver: 'describe',
                  source: 'describe:Account',
                  observedAt: new Date().toISOString(),
                  completeness: 'positive-only',
                },
              },
            ],
          };
        },
      },
    });
    expect((await service.buildAnalysis()).waveResult.unplacedComponents).to.include('ApexClass:Consumer');
    expect(calls).to.equal(0);
    expect((await service.buildAnalysis({ targetOrg: 'alias' })).waveResult.unplacedComponents).to.be.empty;
    expect(calls).to.equal(1);
    expect(scanResult.dependencyResult.graph.get('ApexClass:Consumer')).to.include('CustomField:Account.Name');
  });
  it('orders acyclic override pages before their objects in normal and explain modes', async () => {
    const scanResult = buildScanResult([
      {
        name: 'Tour__c',
        type: 'CustomObject',
        filePath: '/tmp/Tour__c.object-meta.xml',
        dependencies: new Set(['FlexiPage:Tour_Record_Page']),
        dependents: new Set(),
        priorityBoost: 0,
      },
      {
        name: 'Tour_Record_Page',
        type: 'FlexiPage',
        filePath: '/tmp/Tour_Record_Page.flexipage-meta.xml',
        dependencies: new Set(),
        dependents: new Set(),
        priorityBoost: 0,
      },
    ]);
    const service = new ProjectAnalysisService({ scanner: { scan: async () => scanResult } as never });

    const analysis = await service.buildAnalysis({ explainStageConflicts: true });
    expect(analysis.orderedWaves.map((wave) => wave.components)).to.deep.equal([
      ['FlexiPage:Tour_Record_Page'],
      ['CustomObject:Tour__c'],
    ]);
    expect(analysis.waveResult.unplacedComponents).to.be.empty;
    expect(analysis.stageConflicts).to.equal(undefined);
    expect(scanResult.dependencyResult.graph.get('CustomObject:Tour__c')).to.include('FlexiPage:Tour_Record_Page');
    expect((await service.buildAnalysis()).orderedWaves).to.deep.equal(analysis.orderedWaves);
  });

  it('builds analysis results without AI enrichment', async () => {
    const scanResult = buildScanResult([
      {
        name: 'Account',
        type: 'CustomObject',
        filePath: '/tmp/project-analysis-service/objects/Account.object-meta.xml',
        dependencies: new Set(),
        dependents: new Set(),
        priorityBoost: 0,
      },
      {
        name: 'AccountService',
        type: 'ApexClass',
        filePath: '/tmp/project-analysis-service/classes/AccountService.cls',
        dependencies: new Set(['CustomObject:Account']),
        dependents: new Set(),
        priorityBoost: 0,
      },
    ]);

    const service = new ProjectAnalysisService({
      scanner: {
        scan: async () => scanResult,
      } as never,
    });

    const analysis = await service.buildAnalysis();

    expect(analysis.scanResult).to.equal(scanResult);
    expect(analysis.waveResult.waves).to.have.lengthOf(2);
    expect(analysis.orderedWaves.map((wave) => wave.number)).to.deep.equal([1, 2]);
    expect(analysis.priorityOverrides).to.deep.equal({});
    expect(analysis.aiContext).to.equal(undefined);
    expect(analysis.messages).to.deep.equal({
      logs: [],
      warnings: [],
    });
  });

  it('places Employee Copilot GenAiPlannerBundle components after referenced automation metadata', async () => {
    const scanResult = buildScanResult([
      {
        name: 'Resolve_Case',
        type: 'Flow',
        filePath: '/tmp/project-analysis-service/flows/Resolve_Case.flow-meta.xml',
        dependencies: new Set(),
        dependents: new Set(),
        priorityBoost: 0,
      },
      {
        name: 'CopilotActionHandler',
        type: 'ApexClass',
        filePath: '/tmp/project-analysis-service/classes/CopilotActionHandler.cls',
        dependencies: new Set(),
        dependents: new Set(),
        priorityBoost: 0,
      },
      {
        name: 'PHP_Ops_Copilot_Agent',
        type: 'GenAiPlannerBundle',
        filePath: '/tmp/project-analysis-service/genAiPlannerBundles/PHP_Ops_Copilot_Agent',
        dependencies: new Set(['Flow:Resolve_Case', 'ApexClass:CopilotActionHandler']),
        dependents: new Set(),
        priorityBoost: 0,
      },
    ]);
    const service = new ProjectAnalysisService({
      scanner: {
        scan: async () => scanResult,
      } as never,
    });

    const analysis = await service.buildAnalysis();
    const plannerWave = analysis.waveResult.waves.find((wave) =>
      wave.components.includes('GenAiPlannerBundle:PHP_Ops_Copilot_Agent')
    );

    expect(plannerWave).to.exist;
    expect(analysis.waveResult.unplacedComponents).to.not.include('GenAiPlannerBundle:PHP_Ops_Copilot_Agent');
    expect(analysis.orderedWaves.at(-1)?.components).to.include('GenAiPlannerBundle:PHP_Ops_Copilot_Agent');
  });

  it('resolves repo-configured actions to their generated wave', async () => {
    await mkdir('/tmp/project-analysis-service/scripts/apex', { recursive: true });
    await writeFile('/tmp/project-analysis-service/scripts/apex/seed-account.apex', "System.debug('seed');\n");
    const scanResult = buildScanResult([
      {
        name: 'Account',
        type: 'CustomObject',
        filePath: '/tmp/project-analysis-service/objects/Account.object-meta.xml',
        dependencies: new Set(),
        dependents: new Set(),
        priorityBoost: 0,
      },
    ]);
    const service = new ProjectAnalysisService({
      scanner: { scan: async () => scanResult } as never,
      loadConfig: async () => ({
        waveActions: [
          {
            id: 'seed-account',
            phase: 'after',
            when: { components: ['CustomObject:Account'] },
            action: { kind: 'apex-anonymous', script: 'scripts/apex/seed-account.apex' },
          },
        ],
      }),
    });

    const analysis = await service.buildAnalysis();

    expect(analysis.orderedWaves[0].metadata.requiresAction).to.equal(true);
    expect(analysis.orderedWaves[0].metadata.requiredActions?.[0]).to.deep.include({
      id: 'seed-account',
      matchedComponents: ['CustomObject:Account'],
    });
  });

  it('applies AI inference and priority metadata through the shared pipeline', async () => {
    const scanResult = buildScanResult([
      {
        name: 'Account',
        type: 'CustomObject',
        filePath: '/tmp/project-analysis-service/objects/Account.object-meta.xml',
        dependencies: new Set(),
        dependents: new Set(),
        priorityBoost: 0,
      },
      {
        name: 'AccountService',
        type: 'ApexClass',
        filePath: '/tmp/project-analysis-service/classes/AccountService.cls',
        dependencies: new Set(),
        dependents: new Set(),
        priorityBoost: 0,
      },
    ]);

    const service = new ProjectAnalysisService({
      scanner: {
        scan: async () => scanResult,
      } as never,
      createInferenceService: () => ({
        inferDependencies: async () => ({
          dependencies: [
            {
              from: 'AccountService',
              to: 'Account',
              type: 'implicit',
              confidence: 0.91,
              reason: 'Runtime reference',
            },
          ],
          highConfidenceCount: 1,
          totalInferred: 1,
          executionTime: 5,
          usedCache: false,
          fallbackToStatic: false,
        }),
      }),
      createPriorityService: () =>
        ({
          analyzePriorities: async () => ({
            recommendations: [
              {
                componentName: 'AccountService',
                priority: 42,
                confidence: 0.95,
                reason: 'High operational value',
              },
            ],
            aiAdjustments: 1,
            executionTime: 12,
            tokensUsed: 50,
            usedFallback: false,
          }),
          formatDecisionReport: () => 'AI report',
          getProviderConfig: () => ({
            provider: 'openai',
            model: 'gpt-test',
          }),
        } as never),
    });

    const analysis = await service.buildAnalysis({
      useAI: true,
      sourcePath: '/tmp/project-analysis-service',
      orgType: 'Production',
      industry: 'Fintech',
    });

    expect(analysis.scanResult.dependencyResult.stats.totalDependencies).to.equal(1);
    expect(analysis.priorityOverrides['ApexClass:AccountService']).to.deep.include({
      priority: 42,
      source: 'ai',
      confidence: 0.95,
      reason: 'High operational value',
    });
    expect(analysis.aiContext).to.deep.include({
      enabled: true,
      provider: 'openai',
      model: 'gpt-test',
      aiAdjustments: 1,
      inferredDependencies: 1,
      inferenceFallback: false,
      fallback: false,
      waveChangesApplied: true,
      rejectedSuggestions: 0,
    });
    expect(analysis.messages.logs).to.include('  🤖 Using AI priority weighting for wave ordering...');
    expect(analysis.messages.logs).to.include('AI report');
  });
});
