import { expect } from 'chai';
import { describe, it } from 'mocha';
import { WaveBuilder } from '../../../src/waves/wave-builder.js';
import { WaveValidator } from '../../../src/waves/wave-validator.js';
import type { DependencyGraph } from '../../../src/types/dependency.js';

function fixture(): DependencyGraph {
  return new Map([
    ['CustomObject:Invoice__c', new Set(['FlexiPage:Invoice'])],
    ['CustomField:Invoice__c.Value__c', new Set(['CustomObject:Invoice__c'])],
    ['FlexiPage:Invoice', new Set(['CustomObject:Invoice__c', 'LightningComponentBundle:invoice'])],
    ['LightningComponentBundle:invoice', new Set(['ApexClass:Controller'])],
    ['ApexClass:Controller', new Set(['CustomField:Invoice__c.Value__c'])],
    ['PermissionSet:Access', new Set(['CustomObject:Invoice__c'])],
  ]);
}

describe('Object/FlexiPage deployment units', () => {
  it('keeps an unsupported self-cycle blocking', () => {
    const graph: DependencyGraph = new Map([['ApexClass:Self', new Set(['ApexClass:Self'])]]);
    const result = new WaveBuilder().generateWaves(graph);
    expect(result.waves).to.be.empty;
    expect(result.unplacedComponents).to.deep.equal(['ApexClass:Self']);
  });
  it('keeps the transitive chain atomic and places consumers afterwards', () => {
    const graph = fixture();
    const result = new WaveBuilder().generateWaves(graph);
    expect(result.unplacedComponents).to.be.empty;
    expect(result.waves[0].components).to.have.length(5);
    expect(result.waves[1].components).to.deep.equal(['PermissionSet:Access']);
    expect(new WaveValidator().validateWaves(result.waves, graph).errors).to.be.empty;
    expect(graph.get('CustomObject:Invoice__c')).to.include('FlexiPage:Invoice');
  });

  it('refuses to split a unit to satisfy the component limit', () => {
    expect(() => new WaveBuilder({ maxComponentsPerWave: 4 }).generateWaves(fixture())).to.throw(
      'Co-deployment unit exceeds'
    );
  });

  it('does not assume missing external dependencies exist', () => {
    const graph = fixture();
    graph.get('ApexClass:Controller')!.add('ApexClass:Missing');
    const result = new WaveBuilder().generateWaves(graph);
    expect(result.waves).to.be.empty;
    expect(result.unplacedComponents).to.have.length(6);
  });

  for (const executionConstraint of ['must-exist-before', 'activation-after'] as const) {
    it(`does not bypass an explicit ${executionConstraint} edge inside an override closure`, () => {
      const graph = fixture();
      const result = new WaveBuilder({
        dependencyEdges: [
          {
            from: 'LightningComponentBundle:invoice',
            to: 'ApexClass:Controller',
            type: 'hard',
            source: 'parser',
            executionConstraint,
          },
        ],
      }).generateWaves(graph);
      expect(result.unplacedComponents).to.include('CustomObject:Invoice__c');
    });
  }

  it('does not authorize an unrelated cycle inside the dependency closure', () => {
    const graph = fixture();
    graph.get('ApexClass:Controller')!.add('ApexClass:Other');
    graph.set('ApexClass:Other', new Set(['ApexClass:Controller']));
    expect(new WaveBuilder().generateWaves(graph).unplacedComponents).to.include('CustomObject:Invoice__c');
  });

  it('does not absorb unverified activation types into an executable unit', () => {
    const graph = fixture();
    graph.get('FlexiPage:Invoice')!.add('Flow:Activation');
    graph.set('Flow:Activation', new Set(['CustomObject:Invoice__c']));
    const result = new WaveBuilder().generateWaves(graph);
    expect(result.unplacedComponents).to.include('CustomObject:Invoice__c');
    expect(result.unplacedComponents).to.include('Flow:Activation');
  });

  it('rejects a manually split atomic unit', () => {
    const graph = fixture();
    const result = new WaveBuilder().generateWaves(graph);
    const page = result.waves[0].components.pop()!;
    result.waves[1].components.push(page);
    expect(new WaveValidator().validateWaves(result.waves, graph).errors.join(' ')).to.include('unit is split');
  });

  it('merges overlapping closures without duplicating shared components', () => {
    const graph = fixture();
    graph.set('CustomObject:Other__c', new Set(['FlexiPage:Other']));
    graph.set('FlexiPage:Other', new Set(['ApexClass:Controller', 'CustomObject:Other__c']));
    const result = new WaveBuilder().generateWaves(graph);
    const placed = result.waves.flatMap((wave) => wave.components);
    expect(new Set(placed).size).to.equal(graph.size);
    expect(placed).to.have.length(graph.size);
    expect(new WaveValidator().validateWaves(result.waves, graph).errors).to.be.empty;
  });
});
