import { expect } from 'chai';
import { describe, it } from 'mocha';
import type { DependencyEdge, DependencyGraph } from '../../../src/types/dependency.js';
import { WaveBuilder } from '../../../src/waves/wave-builder.js';

describe('Execution cycle diagnostics', () => {
  it('reports a mixed execution cycle even when external dependencies also block it', () => {
    const graph: DependencyGraph = new Map([
      ['CustomObject:Speaker__c', new Set(['FlexiPage:Speaker'])],
      ['FlexiPage:Speaker', new Set(['CustomObject:Speaker__c', 'AuraDefinitionBundle:ImageUploader'])],
      ['AuraDefinitionBundle:ImageUploader', new Set(['ApexClass:Controller', 'force:UnverifiedInterface'])],
      ['ApexClass:Controller', new Set(['CustomObject:Speaker__c'])],
      ['ApexClass:Independent', new Set()],
    ]);
    const result = new WaveBuilder().generateWaves(graph);
    expect(result.circularDependencies).to.have.length(1);
    expect(result.circularDependencies[0].cycle).to.have.members([
      'CustomObject:Speaker__c',
      'FlexiPage:Speaker',
      'AuraDefinitionBundle:ImageUploader',
      'ApexClass:Controller',
    ]);
    expect(result.circularDependencies[0].cycle).not.to.include('force:UnverifiedInterface');
    expect(result.circularDependencies[0].severity).to.equal('error');
    expect(result.circularDependencies[0].message).to.include('Unresolved execution dependency cycle');
    expect(result.unplacedComponents).to.have.length(4);
    expect(result.waves.flatMap((wave) => wave.components)).to.deep.equal(['ApexClass:Independent']);
  });

  it('reports a pure Apex cycle with unknown compilation semantics', () => {
    const graph: DependencyGraph = new Map([
      ['ApexClass:Alpha', new Set(['ApexClass:Beta'])],
      ['ApexClass:Beta', new Set(['ApexClass:Alpha'])],
    ]);
    const result = new WaveBuilder().generateWaves(graph);
    expect(result.circularDependencies.map((entry) => entry.cycle)).to.deep.equal([
      ['ApexClass:Alpha', 'ApexClass:Beta'],
    ]);
    expect(result.waves).to.be.empty;
  });

  it('excludes an authorized Apex compilation unit from unresolved cycles', () => {
    const graph: DependencyGraph = new Map([
      ['ApexClass:Alpha', new Set(['ApexClass:Beta'])],
      ['ApexClass:Beta', new Set(['ApexClass:Alpha'])],
    ]);
    const edges: DependencyEdge[] = [...graph].flatMap(([from, dependencies]) =>
      [...dependencies].map((to) => ({
        from,
        to,
        type: 'hard',
        source: 'parser',
        executionConstraint: 'same-transaction-allowed',
      }))
    );
    const result = new WaveBuilder({ dependencyEdges: edges }).generateWaves(graph);
    expect(result.circularDependencies).to.be.empty;
    expect(result.unplacedComponents).to.be.empty;
    expect(result.waves).to.have.length(1);
  });

  it('does not label an unresolved external prerequisite as a cycle', () => {
    const graph: DependencyGraph = new Map([['ApexClass:Alpha', new Set(['ApexClass:Missing'])]]);
    const result = new WaveBuilder().generateWaves(graph);
    expect(result.circularDependencies).to.be.empty;
    expect(result.unplacedComponents).to.deep.equal(['ApexClass:Alpha']);
  });

  it('reports an unsupported singleton self-cycle', () => {
    const graph: DependencyGraph = new Map([['ApexClass:Self', new Set(['ApexClass:Self'])]]);
    const result = new WaveBuilder().generateWaves(graph);
    expect(result.circularDependencies.map((entry) => entry.cycle)).to.deep.equal([['ApexClass:Self']]);
  });
});
