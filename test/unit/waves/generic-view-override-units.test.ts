import { expect } from 'chai';
import { describe, it } from 'mocha';
import type { DependencyEdge, DependencyGraph } from '../../../src/types/dependency.js';
import { buildDeploymentUnits } from '../../../src/waves/deployment-units.js';
import { WaveBuilder } from '../../../src/waves/wave-builder.js';
import { WaveValidator } from '../../../src/waves/wave-validator.js';

function fixture(names = ['Ledger__c', 'Details', 'uiBridge', 'QueryHandler']) {
  const [objectName, pageName, bundleName, controllerName] = names;
  const object = `CustomObject:${objectName}`;
  const field = `CustomField:${objectName}.Amount__c`;
  const page = `FlexiPage:${pageName}`;
  const bundle = `AuraDefinitionBundle:${bundleName}`;
  const controller = `ApexClass:${controllerName}`;
  const graph: DependencyGraph = new Map([
    [object, new Set([page])],
    [field, new Set([object])],
    [page, new Set([object, bundle])],
    [bundle, new Set([controller])],
    [controller, new Set([field])],
    ['PermissionSet:Reader', new Set([object])],
  ]);
  const edge = (from: string, to: string, relation: DependencyEdge['relation']): DependencyEdge => ({
    from,
    to,
    relation,
    type: 'hard',
    source: 'parser',
    executionConstraint: 'unknown',
  });
  const edges = [
    edge(object, page, 'view-override'),
    edge(page, bundle, 'page-component'),
    edge(bundle, controller, 'aura-controller'),
    edge(controller, field, 'schema-reference'),
    edge(field, object, 'schema-reference'),
  ];
  return { graph, edges, object, field, page, bundle, controller };
}

describe('Generic parser-proven View/Aura deployment units', () => {
  for (const names of [
    ['Ledger__c', 'Details', 'uiBridge', 'QueryHandler'],
    ['Arbitrary__c', 'UnrelatedPageName', 'LowerCaseUi', 'OtherController'],
  ]) {
    it(`groups a renamed schema/page/Aura/controller chain for ${names[0]}`, () => {
      const { graph, edges, object, field, page, bundle, controller } = fixture(names);
      const original = new Map([...graph].map(([node, deps]) => [node, new Set(deps)]));
      const result = new WaveBuilder({ dependencyEdges: edges }).generateWaves(graph);
      expect(result.unplacedComponents).to.be.empty;
      expect(result.waves[0].components).to.have.members([object, field, page, bundle, controller]);
      expect(result.waves[1].components).to.deep.equal(['PermissionSet:Reader']);
      expect(new WaveValidator().validateWaves(result.waves, graph, edges).errors).to.be.empty;
      expect(graph).to.deep.equal(original);
    });
  }

  it('also accepts a direct controller reference to its object', () => {
    const f = fixture();
    f.graph.get(f.controller)!.delete(f.field);
    f.graph.get(f.controller)!.add(f.object);
    f.edges[3] = { ...f.edges[3], to: f.object };
    expect(new WaveBuilder({ dependencyEdges: f.edges }).generateWaves(f.graph).unplacedComponents).to.be.empty;
  });

  for (const index of [0, 1, 2, 3, 4]) {
    it(`does not infer semantic route evidence from endpoint types at link ${index}`, () => {
      const f = fixture();
      f.edges[index] = { ...f.edges[index], relation: undefined };
      expect(new WaveBuilder({ dependencyEdges: f.edges }).generateWaves(f.graph).unplacedComponents).to.include(
        f.bundle
      );
    });
  }

  for (const source of ['manual', 'ai', 'merged'] as const) {
    it(`does not authorize an Aura unit from ${source} evidence`, () => {
      const f = fixture();
      f.edges[2] = { ...f.edges[2], source };
      expect(new WaveBuilder({ dependencyEdges: f.edges }).generateWaves(f.graph).unplacedComponents).to.include(
        f.bundle
      );
    });
  }

  for (const type of ['soft', 'inferred'] as const) {
    it(`does not use a ${type} relation as proof of the required metadata route`, () => {
      const f = fixture();
      f.edges[2] = { ...f.edges[2], type };
      expect(new WaveBuilder({ dependencyEdges: f.edges }).generateWaves(f.graph).unplacedComponents).to.include(
        f.bundle
      );
    });
  }

  for (const executionConstraint of ['must-exist-before', 'activation-after', 'runtime-only'] as const) {
    it(`rejects conflicting ${executionConstraint} evidence even with a compatible duplicate`, () => {
      const f = fixture();
      f.edges.push({ ...f.edges[2], executionConstraint });
      expect(new WaveBuilder({ dependencyEdges: f.edges }).generateWaves(f.graph).unplacedComponents).to.include(
        f.bundle
      );
    });
  }

  it('leaves external prerequisites blocking the entire unit', () => {
    const f = fixture();
    f.graph.get(f.bundle)!.add('vendor:Unavailable');
    const units = buildDeploymentUnits(f.graph, f.edges);
    expect(units.graph.get(units.unitByComponent.get(f.object)!)!.has('vendor:Unavailable')).to.equal(true);
    expect(new WaveBuilder({ dependencyEdges: f.edges }).generateWaves(f.graph).unplacedComponents).to.have.length(
      f.graph.size
    );
  });

  it('does not absorb an unproved Aura child and its return cycle', () => {
    const f = fixture();
    f.graph.get(f.bundle)!.add('AuraDefinitionBundle:UnprovedChild');
    f.graph.set('AuraDefinitionBundle:UnprovedChild', new Set([f.bundle]));
    const units = buildDeploymentUnits(f.graph, f.edges);
    expect(units.unitByComponent.get(f.bundle)).not.to.equal(
      units.unitByComponent.get('AuraDefinitionBundle:UnprovedChild')
    );
    expect(new WaveBuilder({ dependencyEdges: f.edges }).generateWaves(f.graph).unplacedComponents).to.include(
      f.object
    );
  });

  it('rejects an unrelated cycle between individually proven Aura bundles', () => {
    const f = fixture();
    const other = 'AuraDefinitionBundle:Second';
    f.graph.get(f.page)!.add(other);
    f.graph.get(f.bundle)!.add(other);
    f.graph.set(other, new Set([f.controller, f.bundle]));
    f.edges.push({ ...f.edges[1], to: other }, { ...f.edges[2], from: other });
    const units = buildDeploymentUnits(f.graph, f.edges);
    expect(units.unitByComponent.get(f.object)).not.to.equal(units.unitByComponent.get(f.bundle));
    expect(new WaveBuilder({ dependencyEdges: f.edges }).generateWaves(f.graph).unplacedComponents).to.include(
      f.object
    );
  });

  it('does not use another object as proof of return to the overridden schema', () => {
    const f = fixture();
    f.graph.set('CustomObject:Elsewhere__c', new Set());
    f.graph.set(f.controller, new Set(['CustomObject:Elsewhere__c']));
    f.edges[3] = { ...f.edges[3], to: 'CustomObject:Elsewhere__c' };
    const units = buildDeploymentUnits(f.graph, f.edges);
    expect(units.unitByComponent.get(f.object)).not.to.equal(units.unitByComponent.get(f.bundle));
  });

  it('keeps size limits and manual wave splitting enforced', () => {
    const f = fixture();
    expect(() =>
      new WaveBuilder({ dependencyEdges: f.edges, maxComponentsPerWave: 4 }).generateWaves(f.graph)
    ).to.throw('Co-deployment unit exceeds');
    const result = new WaveBuilder({ dependencyEdges: f.edges }).generateWaves(f.graph);
    result.waves[0].components = result.waves[0].components.filter((id) => id !== f.bundle);
    result.waves[1].components.push(f.bundle);
    expect(new WaveValidator().validateWaves(result.waves, f.graph, f.edges).errors.join(' ')).to.include(
      'unit is split'
    );
  });

  it('merges independently proved overlapping object closures without duplication', () => {
    const f = fixture();
    const second = fixture(['Second__c', 'OtherPage', 'OtherUi', 'OtherQuery']);
    for (const [node, dependencies] of second.graph)
      if (node !== 'PermissionSet:Reader') f.graph.set(node, dependencies);
    f.graph.get(second.controller)!.add(f.field);
    const edges = [...f.edges, ...second.edges, { ...f.edges[3], from: second.controller }];
    const result = new WaveBuilder({ dependencyEdges: edges }).generateWaves(f.graph);
    const placed = result.waves.flatMap((wave) => wave.components);
    expect(result.unplacedComponents).to.be.empty;
    expect(new Set(placed).size).to.equal(f.graph.size);
    expect(placed).to.have.length(f.graph.size);
    expect(new WaveValidator().validateWaves(result.waves, f.graph, edges).errors).to.be.empty;
  });

  for (const reverse of [false, true]) {
    for (const missingProof of ['page-component', 'aura-controller', 'schema-reference', undefined] as const) {
      it(`revalidates all shared Aura routes (${missingProof ?? 'fully proved'}, reverse=${reverse})`, () => {
        const f = fixture();
        const otherObject = 'CustomObject:Shared__c';
        const otherPage = 'FlexiPage:SecondView';
        const otherController = 'ApexClass:SecondQuery';
        f.graph.set(otherObject, new Set([otherPage]));
        f.graph.set(otherPage, new Set([otherObject, f.bundle]));
        f.graph.set(otherController, new Set([otherObject]));
        f.graph.get(f.bundle)!.add(otherController);
        f.graph.get(f.controller)!.add(otherObject);
        f.edges.push(
          { ...f.edges[0], from: otherObject, to: otherPage },
          {
            ...f.edges[1],
            from: otherPage,
            relation: missingProof === 'page-component' ? undefined : 'page-component',
          },
          {
            ...f.edges[2],
            to: otherController,
            relation: missingProof === 'aura-controller' ? undefined : 'aura-controller',
          },
          {
            ...f.edges[3],
            to: otherObject,
            relation: missingProof === 'schema-reference' ? undefined : 'schema-reference',
          },
          { ...f.edges[3], from: otherController, to: otherObject }
        );
        const graph = reverse ? new Map([...f.graph].reverse()) : f.graph;
        const result = new WaveBuilder({ dependencyEdges: f.edges }).generateWaves(graph);
        if (missingProof) {
          expect(result.unplacedComponents).to.include.members([f.object, otherObject, f.bundle]);
        } else {
          expect(result.unplacedComponents).to.be.empty;
          expect(new WaveValidator().validateWaves(result.waves, graph, f.edges).errors).to.be.empty;
        }
      });
    }
  }
});
