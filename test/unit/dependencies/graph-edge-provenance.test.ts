import { expect } from 'chai';
import { describe, it } from 'mocha';
import { DependencyGraphBuilder } from '../../../src/dependencies/dependency-graph-builder.js';
import { findCompatibleCycleUnits } from '../../../src/waves/cycle-deployment-units.js';
import type { MetadataDependencyReference } from '../../../src/types/metadata.js';
import { mergeExecutionConstraint } from '../../../src/dependencies/graph-edge-provenance.js';

function reference(overrides: Partial<MetadataDependencyReference> = {}): MetadataDependencyReference {
  return {
    nodeId: 'ApexClass:B',
    kind: 'hard',
    source: 'parser',
    executionConstraint: 'same-transaction-allowed',
    ...overrides,
  };
}
function build(dependencies: MetadataDependencyReference[]) {
  const builder = new DependencyGraphBuilder();
  builder.addComponents([
    {
      name: 'A',
      type: 'ApexClass',
      filePath: '/tmp/A.cls',
      dependencies: new Set(['ApexClass:B']),
      dependencyDetails: dependencies,
      dependents: new Set(),
      priorityBoost: 0,
    },
    {
      name: 'B',
      type: 'ApexClass',
      filePath: '/tmp/B.cls',
      dependencies: new Set(['ApexClass:A']),
      dependencyDetails: [reference({ nodeId: 'ApexClass:A' })],
      dependents: new Set(),
      priorityBoost: 0,
    },
  ]);
  return builder.build();
}

describe('Graph edge provenance', () => {
  it('preserves compilation order when ordinary references are merged in either order', () => {
    expect(mergeExecutionConstraint('compile-order', 'same-transaction-allowed')).to.equal('compile-order');
    expect(mergeExecutionConstraint('same-transaction-allowed', 'compile-order')).to.equal('compile-order');
  });

  for (const constraint of ['unknown', 'must-exist-before', 'activation-after'] as const) {
    it(`does not weaken ${constraint} with compilation order`, () => {
      expect(mergeExecutionConstraint('compile-order', constraint)).to.equal(constraint);
      expect(mergeExecutionConstraint(constraint, 'compile-order')).to.equal(constraint);
    });
  }
  for (const restriction of ['must-exist-before', 'activation-after'] as const) {
    for (const unknown of [undefined, 'unknown'] as const) {
      for (const reverse of [false, true]) {
        it(`retains ${restriction} despite ${String(unknown)} evidence (${reverse})`, () => {
          const details = [
            reference({ executionConstraint: restriction }),
            reference({ executionConstraint: unknown }),
          ];
          const result = build(reverse ? details.reverse() : details);
          expect(result.edges.find((edge) => edge.from === 'ApexClass:A')!.executionConstraint).to.equal(restriction);
        });
      }
    }
  }
  it('preserves structured relation evidence through graph intake', () => {
    const result = build([reference({ relation: 'aura-controller' })]);
    expect(result.edges.find((edge) => edge.from === 'ApexClass:A')!.relation).to.equal('aura-controller');
  });

  for (const relation of [undefined, 'schema-reference'] as const) {
    for (const reverse of [false, true]) {
      it(`does not invent agreement on relation ${String(relation)} (${reverse})`, () => {
        const details = [reference({ relation: 'aura-controller' }), reference({ relation })];
        const result = build(reverse ? details.reverse() : details);
        expect(result.edges.find((edge) => edge.from === 'ApexClass:A')!.relation).to.equal(undefined);
      });
    }
  }

  for (const source of ['manual', 'ai', 'merged'] as const) {
    it(`does not turn explicit ${source} hard references into parser evidence`, () => {
      const result = build([reference({ source })]);
      expect(result.edges.find((edge) => edge.from === 'ApexClass:A')!.source).to.equal(source);
      expect(findCompatibleCycleUnits(result.graph, result.edges)).to.be.empty;
    });
  }

  for (const strict of ['must-exist-before', 'unknown', undefined] as const) {
    for (const reverse of [false, true]) {
      it(`keeps ${String(strict)} restrictions when duplicate order is ${reverse ? 'reversed' : 'forward'}`, () => {
        const details = [reference(), reference({ executionConstraint: strict })];
        const result = build(reverse ? details.reverse() : details);
        expect(result.edges.find((edge) => edge.from === 'ApexClass:A')!.executionConstraint).to.equal(
          strict ?? 'unknown'
        );
        expect(findCompatibleCycleUnits(result.graph, result.edges)).to.be.empty;
      });
    }
  }

  for (const reverse of [false, true]) {
    it(`merges conflicting provenance conservatively (${reverse ? 'reverse' : 'forward'})`, () => {
      const details = [reference(), reference({ source: 'manual' })];
      const result = build(reverse ? details.reverse() : details);
      expect(result.edges.find((edge) => edge.from === 'ApexClass:A')!.source).to.equal('merged');
      expect(findCompatibleCycleUnits(result.graph, result.edges)).to.be.empty;
    });
  }

  it('allows duplicate positive parser evidence without changing graph semantics', () => {
    const result = build([reference(), reference()]);
    expect(result.edges).to.have.length(2);
    expect(findCompatibleCycleUnits(result.graph, result.edges)).to.have.length(1);
  });

  it('does not invent parser provenance when a structured reference omits it', () => {
    const result = build([reference({ source: undefined })]);
    expect(result.edges.find((edge) => edge.from === 'ApexClass:A')!.source).to.equal(undefined);
    expect(findCompatibleCycleUnits(result.graph, result.edges)).to.be.empty;
  });
});
