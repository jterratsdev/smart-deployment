import { expect } from 'chai';
import { describe, it } from 'mocha';
import { createDeploymentPlanFingerprint } from '../../../src/types/manual-checkpoint.js';
import { TestPlanService } from '../../../src/deployment/test-plan-service.js';
import { parseApexClassComponent } from '../../../src/services/scanners/code-metadata-scanner.js';
import type { ApexClass, MetadataComponent } from '../../../src/types/metadata.js';
import type { Wave } from '../../../src/waves/wave-builder.js';

const wave: Wave = {
  number: 1,
  components: ['ApexClass:Service'],
  metadata: { componentCount: 1, types: ['ApexClass'], maxDepth: 0, hasCircularDeps: false, estimatedTime: 30 },
};

function component(name: string, dependencies: string[] = [], testFor: string[] = []): MetadataComponent {
  return {
    type: 'ApexClass',
    name,
    filePath: `${name}.cls`,
    isTest: true,
    testFor,
    dependencies: new Set(dependencies),
    dependents: new Set(),
    priorityBoost: 0,
  } as ApexClass;
}

function select(components: MetadataComponent[], pattern?: string): string[] {
  const service = new TestPlanService();
  return service.resolveTestPlan(wave, false, service.createExecutor(components, pattern)).tests;
}

describe('Test class catalog selection', () => {
  it('falls back to all local tests when any deployed code has no known related test', () => {
    const service = new TestPlanService();
    const executor = service.createExecutor([component('ServiceTest')]);
    const plan = service.resolveTestPlan(
      { ...wave, components: ['ApexClass:Service', 'ApexClass:Other'] },
      false,
      executor
    );
    expect(plan.testLevel).to.equal('RunLocalTests');
    expect(plan.tests).to.deep.equal([]);
  });

  it('binds configured naming selection to the resumable plan fingerprint', () => {
    const options = { waves: [wave], checkpoints: [], destructive: false, skipTests: false };
    expect(createDeploymentPlanFingerprint(options)).to.equal(
      createDeploymentPlanFingerprint({ ...options, testClassPattern: undefined })
    );
    expect(createDeploymentPlanFingerprint({ ...options, testClassPattern: '{name}_Test' })).not.to.equal(
      createDeploymentPlanFingerprint({ ...options, testClassPattern: 'Verify_{name}' })
    );
  });

  it('prioritizes explicit testFor over reference and naming matches', () => {
    expect(
      select([
        component('BehaviorSpec', [], ['ApexClass:Service']),
        component('ReferencedSpec', ['ApexClass:Service']),
        component('ServiceTest'),
      ])
    ).to.deep.equal(['BehaviorSpec']);
  });

  it('prioritizes references over naming matches', () => {
    expect(select([component('BehaviorSpec', ['ApexClass:Service']), component('ServiceTest')])).to.deep.equal([
      'BehaviorSpec',
    ]);
  });

  it('matches configured patterns only against discovered tests', () => {
    expect(select([component('Verify_Service')], 'Verify_{name}')).to.deep.equal(['Verify_Service']);
    expect(select([], 'Verify_{name}')).to.deep.equal([]);
  });

  it('does not classify production classes containing Test as tests', () => {
    const production = { ...component('ServiceTest'), isTest: false } as ApexClass;
    expect(select([production])).to.deep.equal([]);
  });

  it('retains explicitly deployed test classes with unconventional names', () => {
    const service = new TestPlanService();
    const executor = service.createExecutor([component('BehaviorSpec')]);
    expect(
      service.resolveTestPlan({ ...wave, components: ['ApexClass:BehaviorSpec'] }, false, executor).tests
    ).to.deep.equal(['BehaviorSpec']);
  });

  it('carries annotation targets from scanner through test planning', async () => {
    const source = "@IsTest(testFor='ApexClass:Service,ApexTrigger:AccountTrigger') private class BehaviorSpec {}";
    const scanned = await parseApexClassComponent('BehaviorSpec.cls', {
      readFile: (() => Promise.resolve(source)) as never,
      fileExists: () => Promise.resolve(false),
      shouldIgnore: () => false,
      errors: [],
    });
    expect(scanned).not.to.equal(undefined);
    expect(select([scanned!])).to.deep.equal(['BehaviorSpec']);
    const service = new TestPlanService();
    const triggerWave = {
      ...wave,
      components: ['ApexTrigger:AccountTrigger'],
      metadata: { ...wave.metadata, types: ['ApexTrigger'] as Wave['metadata']['types'] },
    };
    expect(service.resolveTestPlan(triggerWave, false, service.createExecutor([scanned!])).tests).to.deep.equal([
      'BehaviorSpec',
    ]);
  });
});
