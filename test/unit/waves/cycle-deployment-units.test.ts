import { expect } from 'chai';
import { describe, it } from 'mocha';
import type { DependencyEdge, DependencyGraph } from '../../../src/types/dependency.js';
import { Logger } from '../../../src/utils/logger.js';
import { WaveBuilder } from '../../../src/waves/wave-builder.js';
import { WaveValidator } from '../../../src/waves/wave-validator.js';

function fixture(): { graph: DependencyGraph; edges: DependencyEdge[] } {
  return {
    graph: new Map([
      ['ApexClass:First', new Set(['ApexClass:Second'])],
      ['ApexClass:Second', new Set(['ApexClass:First'])],
      ['ApexClass:Consumer', new Set(['ApexClass:First'])],
    ]),
    edges: [
      {
        from: 'ApexClass:First',
        to: 'ApexClass:Second',
        type: 'hard',
        source: 'parser',
        executionConstraint: 'same-transaction-allowed',
      },
      {
        from: 'ApexClass:Second',
        to: 'ApexClass:First',
        type: 'hard',
        source: 'parser',
        executionConstraint: 'same-transaction-allowed',
      },
    ],
  };
}

describe('Compatible cycle deployment units', () => {
  it('reports expanded component counts separately from deployment units', () => {
    const { graph, edges } = fixture();
    const original = Object.getOwnPropertyDescriptor(Logger.prototype, 'info')!;
    const events: unknown[] = [];
    try {
      Logger.prototype.info = (message, context) => {
        if (message === 'Wave generation completed') events.push(context);
      };
      const builder = new WaveBuilder({ dependencyEdges: edges });
      builder.generateWaves(graph);
      graph.get('ApexClass:First')!.add('ApexClass:Missing');
      builder.generateWaves(graph);
    } finally {
      Object.defineProperty(Logger.prototype, 'info', original);
    }
    expect(events).to.have.length(2);
    expect(events[0]).to.include({ waves: 2, components: 3, unplaced: 0, deploymentUnits: 2 });
    expect(events[1]).to.include({ waves: 0, components: 0, unplaced: 3, deploymentUnits: 2 });
  });
  it('groups acyclic Apex inheritance with mutual references but rejects circular inheritance', () => {
    const { graph, edges } = fixture();
    edges[0].executionConstraint = 'compile-order';
    const result = new WaveBuilder({ dependencyEdges: edges }).generateWaves(graph);
    expect(result.unplacedComponents).to.be.empty;
    expect(result.waves[0].components).to.deep.equal(['ApexClass:First', 'ApexClass:Second']);
    expect(new WaveValidator().validateWaves(result.waves, graph, edges).errors).to.be.empty;
    edges[1].executionConstraint = 'compile-order';
    expect(new WaveBuilder({ dependencyEdges: edges }).generateWaves(graph).waves).to.be.empty;
  });

  it('does not let compilation order override a strict constraint', () => {
    const { graph, edges } = fixture();
    edges.push({ ...edges[0], executionConstraint: 'compile-order' });
    edges[0].executionConstraint = 'must-exist-before';
    expect(new WaveBuilder({ dependencyEdges: edges }).generateWaves(graph).waves).to.be.empty;
  });

  it('places compatible mutual references unchanged in one wave and consumers afterwards', () => {
    const { graph, edges } = fixture();
    const result = new WaveBuilder({ dependencyEdges: edges }).generateWaves(graph);
    expect(result.unplacedComponents).to.be.empty;
    expect(result.waves.map((wave) => wave.components)).to.deep.equal([
      ['ApexClass:First', 'ApexClass:Second'],
      ['ApexClass:Consumer'],
    ]);
    expect(new WaveValidator().validateWaves(result.waves, graph, edges).errors).to.be.empty;
    expect([...graph.get('ApexClass:First')!]).to.deep.equal(['ApexClass:Second']);
  });

  for (const constraint of [undefined, 'unknown', 'must-exist-before', 'activation-after'] as const) {
    it(`keeps a cycle blocked when an internal constraint is ${String(constraint)}`, () => {
      const { graph, edges } = fixture();
      edges[0].executionConstraint = constraint;
      const result = new WaveBuilder({ dependencyEdges: edges }).generateWaves(graph);
      expect(result.waves).to.be.empty;
      expect(result.unplacedComponents).to.have.length(3);
    });
  }

  it('does not authorize compilation using inferred evidence or conflicting duplicate evidence', () => {
    const { graph, edges } = fixture();
    edges[0].source = 'ai';
    expect(new WaveBuilder({ dependencyEdges: edges }).generateWaves(graph).waves).to.be.empty;
    edges[0].source = 'parser';
    edges.push({ ...edges[0], executionConstraint: 'must-exist-before' });
    expect(new WaveBuilder({ dependencyEdges: edges }).generateWaves(graph).waves).to.be.empty;
  });

  it('keeps external prerequisites blocking a contracted cycle', () => {
    const { graph, edges } = fixture();
    graph.get('ApexClass:First')!.add('ApexClass:Unavailable');
    const result = new WaveBuilder({ dependencyEdges: edges }).generateWaves(graph);
    expect(result.waves).to.be.empty;
    expect(result.unplacedComponents).to.have.length(3);
  });

  it('does not split a compile unit to satisfy a component limit', () => {
    const { graph, edges } = fixture();
    expect(() => new WaveBuilder({ dependencyEdges: edges, maxComponentsPerWave: 1 }).generateWaves(graph)).to.throw(
      'Co-deployment unit exceeds'
    );
  });

  it('rejects a manually split compilation unit', () => {
    const { graph, edges } = fixture();
    const { waves } = new WaveBuilder({ dependencyEdges: edges }).generateWaves(graph);
    waves[1].components.push(waves[0].components.pop()!);
    expect(new WaveValidator().validateWaves(waves, graph, edges).errors.join(' ')).to.include('unit is split');
  });

  it('groups mixed metadata cycles only with explicit compatible constraints', () => {
    const graph: DependencyGraph = new Map([
      ['ApexClass:First', new Set(['Flow:Second'])],
      ['Flow:Second', new Set(['ApexClass:First'])],
    ]);
    const edges: DependencyEdge[] = [...graph].flatMap(([from, deps]) =>
      [...deps].map((to) => ({
        from,
        to,
        type: 'hard',
        source: 'parser',
        executionConstraint: 'same-transaction-allowed',
      }))
    );
    const result = new WaveBuilder({ dependencyEdges: edges }).generateWaves(graph);
    expect(result.waves.map((wave) => wave.components)).to.deep.equal([['ApexClass:First', 'Flow:Second']]);
    expect(new WaveValidator().validateWaves(result.waves, graph, edges).errors).to.be.empty;
    expect(() => new WaveBuilder({ dependencyEdges: edges, maxComponentsPerWave: 1 }).generateWaves(graph)).to.throw(
      'Co-deployment unit exceeds'
    );
    for (const constraint of [
      undefined,
      'unknown',
      'must-exist-before',
      'activation-after',
      'compile-order',
    ] as const) {
      edges[0].executionConstraint = constraint;
      expect(new WaveBuilder({ dependencyEdges: edges }).generateWaves(graph).waves).to.be.empty;
    }
  });

  it('rejects unresolved externals and unsupported self-cycles in manually supplied waves', () => {
    const { graph, edges } = fixture();
    const { waves } = new WaveBuilder({ dependencyEdges: edges }).generateWaves(graph);
    graph.get('ApexClass:Consumer')!.add('ApexClass:Missing');
    graph.get('ApexClass:Consumer')!.add('ApexClass:Consumer');
    const errors = new WaveValidator().validateWaves(waves, graph, edges).errors.join(' ');
    expect(errors).to.include('Unresolved dependency ApexClass:Missing');
    expect(errors).to.include('Unsupported self dependency ApexClass:Consumer');
  });

  it('orders mixed cycle units after prerequisites and before consumers without splitting the unit', () => {
    const graph: DependencyGraph = new Map([
      ['CustomField:Example__c.Value__c', new Set<string>()],
      ['ApexClass:Service', new Set(['Flow:Process', 'CustomField:Example__c.Value__c'])],
      ['Flow:Process', new Set(['ApexClass:Service'])],
      ['PermissionSet:Access', new Set(['Flow:Process'])],
    ]);
    const edges: DependencyEdge[] = [
      {
        from: 'ApexClass:Service',
        to: 'Flow:Process',
        type: 'hard',
        source: 'parser',
        executionConstraint: 'same-transaction-allowed',
      },
      {
        from: 'Flow:Process',
        to: 'ApexClass:Service',
        type: 'hard',
        source: 'parser',
        executionConstraint: 'same-transaction-allowed',
      },
    ];
    const builder = new WaveBuilder({ dependencyEdges: edges, maxComponentsPerWave: 2 });
    const result = builder.generateWaves(graph);
    expect(result.waves.map((wave) => wave.components)).to.deep.equal([
      ['CustomField:Example__c.Value__c'],
      ['ApexClass:Service', 'Flow:Process'],
      ['PermissionSet:Access'],
    ]);
    expect(result.unplacedComponents).to.be.empty;
    expect(new WaveValidator().validateWaves(result.waves, graph, edges).errors).to.be.empty;
    graph.delete('CustomField:Example__c.Value__c');
    expect(builder.generateWaves(graph).waves).to.be.empty;
  });
});
