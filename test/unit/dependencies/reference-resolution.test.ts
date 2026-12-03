import { expect } from 'chai';
import { describe, it } from 'mocha';
import { buildExecutionProjection, resolvePlatformReferences } from '../../../src/dependencies/reference-resolution.js';
import type { DependencyGraph } from '../../../src/types/dependency.js';
import type { ReferenceResolution, ReferenceResolutionReport } from '../../../src/types/reference-resolution.js';

const target = { orgId: '00D123', principal: '005123', apiVersion: '68.0' };
const now = '2026-11-04T12:00:00.000Z';
const reference = 'CustomField:Account.Name';
function present(): ReferenceResolution {
  return {
    reference,
    status: 'target-present',
    reason: 'Observed',
    evidence: {
      ...target,
      resolver: 'describe',
      source: '/sobjects/Account/describe',
      observedAt: now,
      completeness: 'positive-only',
    },
  };
}
function report(observation = present()): ReferenceResolutionReport {
  return { target, observations: [observation] };
}
function graph(): DependencyGraph {
  return new Map([['Layout:Account-Test', new Set([reference])]]);
}

describe('Execution reference projection', () => {
  it('preserves local definitions behind a resolved schema alias and rejects conflicting bindings', () => {
    const alias = 'ReportTypeRelationship:Account.Contacts';
    const field = 'CustomField:Contact.AccountId';
    const source: DependencyGraph = new Map([
      ['ReportType:Accounts', new Set([alias])],
      [field, new Set()],
    ]);
    const observation = { ...present(), reference: alias, boundReferences: [field, 'CustomObject:Contact'] };
    const projected = buildExecutionProjection(source, report(observation), { target, now });
    expect([...projected.graph.get('ReportType:Accounts')!]).to.deep.equal([field]);
    expect([...source.get('ReportType:Accounts')!]).to.deep.equal([alias]);
    const conflicting = buildExecutionProjection(
      source,
      { target, observations: [observation, { ...observation, boundReferences: ['CustomField:Contact.OtherId'] }] },
      { target, now }
    );
    expect([...conflicting.graph.get('ReportType:Accounts')!]).to.deep.equal([alias]);
    const stale = { ...observation, evidence: { ...observation.evidence!, observedAt: '2026-11-04T11:00:00.000Z' } };
    expect([
      ...buildExecutionProjection(source, report(stale), { target, now }).graph.get('ReportType:Accounts')!,
    ]).to.deep.equal([alias]);
  });
  it('satisfies observed external prerequisites without mutating source references', () => {
    const source = graph();
    const projection = buildExecutionProjection(source, report(), { target, now });
    expect([...projection.graph.get('Layout:Account-Test')!]).to.deep.equal([]);
    expect([...source.get('Layout:Account-Test')!]).to.deep.equal([reference]);
  });

  it('rejects malformed concrete schema bindings without dropping the original prerequisite', () => {
    const observation = { ...present(), boundReferences: ['ApexClass:Unrelated'] };
    const projection = buildExecutionProjection(graph(), report(observation), { target, now });
    expect(projection.resolutions.observations[0].status).to.equal('target-unknown');
    expect([...projection.graph.get('Layout:Account-Test')!]).to.deep.equal([reference]);
  });

  it('never substitutes an old target definition for a changed local component', () => {
    const source = graph();
    source.set(reference, new Set());
    expect([
      ...buildExecutionProjection(source, report(), { target, now }).graph.get('Layout:Account-Test')!,
    ]).to.deep.equal([reference]);
  });

  for (const variation of [
    'org',
    'principal',
    'apiVersion',
    'stale',
    'future',
    'missing',
    'noExpectedTarget',
  ] as const) {
    it(`keeps unresolved dependencies for ${variation} evidence`, () => {
      const observation = present();
      const options = { target, now };
      if (variation === 'org') observation.evidence!.orgId = 'other';
      if (variation === 'principal') observation.evidence!.principal = 'other';
      if (variation === 'apiVersion') observation.evidence!.apiVersion = '67.0';
      if (variation === 'stale') observation.evidence!.observedAt = '2026-11-04T11:54:59.000Z';
      if (variation === 'future') observation.evidence!.observedAt = '2026-11-04T12:00:01.000Z';
      if (variation === 'missing') delete observation.evidence;
      const result = buildExecutionProjection(
        graph(),
        report(observation),
        variation === 'noExpectedTarget' ? { now } : options
      );
      expect([...result.graph.get('Layout:Account-Test')!]).to.deep.equal([reference]);
      expect(result.resolutions.observations[0].status).to.equal('target-unknown');
    });
  }

  it('requires the report target as well as each observation to match', () => {
    expect(
      buildExecutionProjection(graph(), { ...report(), target: { ...target, orgId: 'other' } }, { target, now })
        .resolutions.observations[0].status
    ).to.equal('target-unknown');
  });

  it('downgrades non-authoritative absence and keeps authoritative missing references blocked', () => {
    const observation = { ...present(), status: 'target-missing' as const };
    expect(
      buildExecutionProjection(graph(), report(observation), { target, now }).resolutions.observations[0].status
    ).to.equal('target-unknown');
    observation.evidence!.completeness = 'authoritative';
    const result = buildExecutionProjection(graph(), report(observation), { target, now });
    expect(result.resolutions.observations[0].status).to.equal('target-missing');
    expect([...result.graph.get('Layout:Account-Test')!]).to.deep.equal([reference]);
  });

  it('does not erase a reference with conflicting evidence', () => {
    const result = buildExecutionProjection(
      graph(),
      { target, observations: [present(), { reference, status: 'ambiguous', reason: 'Conflict' }] },
      { target, now }
    );
    expect([...result.graph.get('Layout:Account-Test')!]).to.deep.equal([reference]);
  });

  it('distinguishes inactive matching rules from ready prerequisites', () => {
    const rule = 'MatchingRule:Account.Standard';
    const source: DependencyGraph = new Map([['DuplicateRule:Account.Test', new Set([rule])]]);
    const observation = { ...present(), reference: rule, readiness: 'inactive' as const };
    expect(
      buildExecutionProjection(source, report(observation), { target, now })
        .graph.get('DuplicateRule:Account.Test')!
        .has(rule)
    ).to.equal(true);
    expect(
      buildExecutionProjection(source, report({ ...observation, readiness: 'active' }), { target, now }).graph.get(
        'DuplicateRule:Account.Test'
      )!.size
    ).to.equal(0);
  });

  it('resolves only the exact documented platform contract in the tested API range offline', () => {
    const refs = ['force:hasRecordId', 'force:otherInterface', 'runtime_unknown:component'];
    const source: DependencyGraph = new Map([['AuraDefinitionBundle:Card', new Set(refs)]]);
    const observations = resolvePlatformReferences(refs, '68.0', now);
    expect([...buildExecutionProjection(source, observations).graph.get('AuraDefinitionBundle:Card')!]).to.deep.equal(
      refs.slice(1)
    );
    expect(resolvePlatformReferences(refs, '60.0', now).observations).to.be.empty;
    observations.observations[0].evidence!.source = 'untrusted';
    expect(buildExecutionProjection(source, observations).graph.get('AuraDefinitionBundle:Card')!.size).to.equal(3);
  });
});
