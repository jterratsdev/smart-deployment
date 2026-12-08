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
  it('resolves complete catalog event names without collapsing unknown package names', async () => {
    const refs = await resolveApexReferences(
      '/src/triggers/Handler.trigger',
      [dependency('e', 'Order_Event', true), dependency('Type', 'vendor', true)],
      async () => false,
      new Set(['Order_Event__e'])
    );
    expect(refs).to.deep.equal(['CustomObject:Order_Event__e', 'ApexClass:vendor__Type']);
  });
  it('binds exact catalog objects while preserving local classes and unknown qualifiers', async () => {
    const refs = await resolveApexReferences(
      '/src/classes/Caller.cls',
      [
        dependency('AsyncApexJob'),
        dependency('Organization'),
        dependency('Missing'),
        dependency('AsyncApexJob', 'vendor'),
        { ...dependency('SObjectType', 'AsyncApexJob'), type: 'static_method' },
      ],
      async (file) => file === '/src/classes/Organization.cls',
      new Set(['AsyncApexJob', 'Organization'])
    );
    expect(refs).to.deep.equal([
      'CustomObject:AsyncApexJob',
      'ApexClass:Organization',
      'ApexClass:Missing',
      'ApexClass:vendor.AsyncApexJob',
      'CustomObject:AsyncApexJob',
    ]);
  });
  it('resolves describe receivers to schema prerequisites and page receivers to pages', async () => {
    const refs = await resolveApexReferences(
      '/src/classes/Caller.cls',
      [
        { ...dependency('SObjectType', 'Account'), type: 'static_method' },
        { ...dependency('OwnerId', 'Contact'), type: 'static_method' },
        { ...dependency('c.Asset_Class__c', 'Fund', true), type: 'static_method' },
        { ...dependency('ChangePassword', 'Page'), type: 'static_method' },
        { ...dependency('SObjectType', 'vendor'), type: 'static_method' },
      ],
      async (file) =>
        [
          '/src/objects/Account/Account.object-meta.xml',
          '/src/objects/Contact/Contact.object-meta.xml',
          '/src/objects/Fund__c/Fund__c.object-meta.xml',
        ].includes(file)
    );
    expect(refs).to.deep.equal([
      'CustomObject:Account',
      'CustomField:Contact.OwnerId',
      'CustomField:Fund__c.Asset_Class__c',
      'VisualforcePage:ChangePassword',
      'ApexClass:vendor.SObjectType',
    ]);
  });

  it('keeps local class owners ahead of similarly named schema and page receivers', async () => {
    const refs = await resolveApexReferences(
      '/src/classes/Caller.cls',
      [
        { ...dependency('OwnerId', 'Contact'), type: 'static_method' },
        { ...dependency('Service', 'Page'), type: 'static_method' },
      ],
      async (file) =>
        ['/src/classes/Contact.cls', '/src/classes/Page.cls', '/src/objects/Contact/Contact.object-meta.xml'].includes(
          file
        )
    );
    expect(refs).to.deep.equal(['ApexClass:Contact', 'ApexClass:Page']);
  });
  it('resolves explicit field tokens without truncating unsupported nested receivers', async () => {
    const refs = await resolveApexReferences(
      '/src/classes/Caller.cls',
      [
        { ...dependency('Fields.Name', 'Account'), type: 'static_method' },
        { ...dependency('FieldSets.MySet', 'Account'), type: 'static_method' },
      ],
      async (file) => file === '/src/objects/Account/Account.object-meta.xml'
    );
    expect(refs).to.deep.equal(['CustomField:Account.Name', 'ApexClass:Account.FieldSets.MySet']);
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
  it('resolves suffixed event identities from exact local definitions before namespace fallback', async () => {
    const refs = await resolveApexReferences(
      '/src/classes/Caller.cls',
      [
        dependency('e', 'Order_Event', true),
        dependency('ChangeEvent', 'pkg', true),
        dependency('e', 'ClassWins', true),
        dependency('e', 'Absent', true),
      ],
      async (file) =>
        [
          '/src/objects/Order_Event__e/Order_Event__e.object-meta.xml',
          '/src/objects/pkg__ChangeEvent/pkg__ChangeEvent.object-meta.xml',
          '/src/classes/ClassWins__e.cls',
          '/src/objects/ClassWins__e/ClassWins__e.object-meta.xml',
        ].includes(file)
    );
    expect(refs).to.deep.equal([
      'CustomObject:Order_Event__e',
      'CustomObject:pkg__ChangeEvent',
      'ApexClass:ClassWins__e',
      'ApexClass:Absent__e',
    ]);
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
        expect(refs[0].executionConstraint).to.equal(
          strictType === 'dynamic_instantiation' ? 'must-exist-before' : 'compile-order'
        );
      }
    });
  }
});
