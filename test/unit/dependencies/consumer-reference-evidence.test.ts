import { expect } from 'chai';
import { describe, it } from 'mocha';
import { buildExecutionProjection } from '../../../src/dependencies/reference-resolution.js';

describe('Consumer-bound reference evidence', () => {
  const target = { orgId: 'org', principal: 'user', apiVersion: '67.0' };
  const now = '2026-12-08T00:00:00.000Z';
  const digest = 'a'.repeat(64);
  const reference = 'forceChatter:recordFeedContainer';
  const consumer = { nodeId: 'FlexiPage:Verified', sourceDigest: digest };
  const observation = {
    reference,
    consumer,
    status: 'target-present' as const,
    reason: 'Native page validation',
    evidence: {
      ...target,
      resolver: 'native-page-validation',
      source: 'MetadataAPI:checkOnly:job',
      observedAt: now,
      completeness: 'positive-only' as const,
    },
  };
  const graph = new Map([
    ['FlexiPage:Verified', new Set([reference, 'CustomField:Account.Required__c'])],
    ['FlexiPage:Other', new Set([reference])],
  ]);
  const report = {
    target,
    observations: [{ reference, status: 'target-unknown' as const, reason: 'No global evidence' }, observation],
  };

  it('resolves only the verified consumer and preserves unrelated prerequisites', () => {
    const options = { target, now, sourceDigests: new Map([[consumer.nodeId, digest]]) };
    const result = buildExecutionProjection(graph, report, options);
    expect([...result.graph.get('FlexiPage:Verified')!]).to.deep.equal(['CustomField:Account.Required__c']);
    expect([...result.graph.get('FlexiPage:Other')!]).to.deep.equal([reference]);
    expect(graph.get('FlexiPage:Verified')?.has(reference)).to.equal(true);
  });

  it('rejects absent or changed source, stale evidence and a changed target', () => {
    for (const options of [
      { target, now },
      { target, now, sourceDigests: new Map([[consumer.nodeId, 'b'.repeat(64)]]) },
      { target, now: '2026-12-08T01:00:00.000Z', sourceDigests: new Map([[consumer.nodeId, digest]]) },
      { target: { ...target, orgId: 'other' }, now, sourceDigests: new Map([[consumer.nodeId, digest]]) },
    ])
      expect(buildExecutionProjection(graph, report, options).graph.get(consumer.nodeId)?.has(reference)).to.equal(
        true
      );
  });

  it('retains local definitions even when a page has native validation evidence', () => {
    const local = new Map([...graph, [reference, new Set<string>()]]);
    const options = { target, now, sourceDigests: new Map([[consumer.nodeId, digest]]) };
    expect(buildExecutionProjection(local, report, options).graph.get(consumer.nodeId)?.has(reference)).to.equal(true);
  });
});
