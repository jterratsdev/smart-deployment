import { expect } from 'chai';
import { describe, it } from 'mocha';
import {
  buildApexDependencyDetails,
  resolveApexReferences,
} from '../../../src/services/scanners/apex-reference-resolver.js';
import type { ApexDependency } from '../../../src/parsers/apex-class-parser-model.js';
import { buildExecutionProjection } from '../../../src/dependencies/reference-resolution.js';

describe('Apex reference resolution', () => {
  const dependency = (className: string, namespace?: string, isManagedPackage = false): ApexDependency => ({
    className,
    namespace,
    isManagedPackage,
    isStandard: false,
    type: 'instantiation',
  });
  it('binds nested classes to a source owner while preserving unavailable and managed qualifiers', async () => {
    const refs = await resolveApexReferences(
      '/src/classes/Caller.cls',
      [dependency('Inner', 'Owner'), dependency('Inner', 'Absent'), dependency('Inner', 'Owner', true)],
      async (file) => file === '/src/classes/Owner.cls'
    );
    expect(refs).to.deep.equal(['ApexClass:Owner', 'ApexClass:Absent.Inner', 'ApexClass:Owner__Inner']);
  });
  it('binds local objects and keeps a same-name class authoritative', async () => {
    const refs = await resolveApexReferences(
      '/src/classes/Caller.cls',
      [dependency('Thing'), dependency('Other'), dependency('c', 'Bear')],
      async (file) =>
        [
          '/src/classes/Thing.cls',
          '/src/objects/Thing/Thing.object-meta.xml',
          '/src/objects/Other/Other.object-meta.xml',
        ].includes(file)
    );
    expect(refs).to.deep.equal(['ApexClass:Thing', 'CustomObject:Other', 'CustomObject:Bear__c']);
  });

  it('classifies documented sObjects without requiring customizable object source files', async () => {
    const names = ['Profile', 'ContentVersion', 'ContentDocumentLink', 'User'];
    const refs = await resolveApexReferences(
      '/src/classes/Caller.cls',
      names.map((name) => dependency(name)),
      async () => false
    );
    expect(refs).to.deep.equal(names.map((name) => `CustomObject:${name}`));
    const graph = new Map([['ApexClass:Caller', new Set(refs)]]);
    const projected = buildExecutionProjection(graph, { observations: [] });
    expect([...projected.graph.get('ApexClass:Caller')!]).to.deep.equal(refs);
  });

  it('preserves local class precedence and unknown or managed identities', async () => {
    const refs = await resolveApexReferences(
      '/src/classes/Caller.cls',
      [dependency('Profile'), dependency('Unknown'), dependency('Profile', 'pkg', true), dependency('profile')],
      async (file) => file === '/src/classes/Profile.cls'
    );
    expect(refs).to.deep.equal([
      'ApexClass:Profile',
      'ApexClass:Unknown',
      'ApexClass:pkg__Profile',
      'ApexClass:profile',
    ]);
  });

  it('does not assign Apex compilation semantics to standard sObjects', async () => {
    const refs = await buildApexDependencyDetails(
      '/src/classes/Caller.cls',
      [dependency('Profile')],
      async () => false
    );
    expect(refs[0]).to.include({ nodeId: 'CustomObject:Profile', kind: 'hard', executionConstraint: 'unknown' });
  });

  it('marks compile references explicitly and keeps schema semantics separate', async () => {
    const refs = await buildApexDependencyDetails(
      '/src/classes/Caller.cls',
      [dependency('Other'), dependency('c', 'Bear')],
      async () => false
    );
    expect(refs.map((ref) => ref.executionConstraint)).to.deep.equal(['same-transaction-allowed', 'unknown']);
  });

  for (const strictType of ['extends', 'implements', 'dynamic_instantiation'] as const) {
    it(`keeps ${strictType} ordering when another reference to that class is compilable`, async () => {
      const strict = { ...dependency('Other'), type: strictType };
      const results = await Promise.all(
        [
          [strict, dependency('Other')],
          [dependency('Other'), strict],
        ].map(async (deps) => buildApexDependencyDetails('/src/classes/Caller.cls', deps, async () => false))
      );
      for (const refs of results) {
        expect(refs).to.have.length(1);
        expect(refs[0].executionConstraint).to.equal('must-exist-before');
      }
    });
  }
});
