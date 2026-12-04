import { expect } from 'chai';
import { describe, it } from 'mocha';
import { refreshExpiredReferenceEvidence } from '../../../src/analysis/reference-evidence-refresh.js';
import { resolveAnalysisReferences } from '../../../src/analysis/reference-resolution-service.js';
import { DependencyGraphBuilder } from '../../../src/dependencies/dependency-graph-builder.js';
import type { ReferenceResolutionReport } from '../../../src/types/reference-resolution.js';

describe('Reference evidence refresh', () => {
  it('refreshes only expired observations once and preserves the original target context', async () => {
    const now = Date.parse('2026-12-04T09:00:00.000Z');
    const target = { orgId: 'org', principal: 'user', apiVersion: '67.0' };
    await Promise.all(
      ['valid', 'stale', 'different-org', 'different-user', 'different-api', 'missing'].map(async (mode) => {
        const report: ReferenceResolutionReport = {
          target,
          observations: ['Old', 'Fresh', 'Unknown'].map((name) => ({
            reference: `CustomObject:${name}`,
            status: name === 'Unknown' ? 'target-unknown' : 'target-present',
            reason: 'Observed',
            evidence: {
              ...target,
              resolver: 'test',
              source: 'describe',
              completeness: 'positive-only',
              observedAt: new Date(now - (name === 'Fresh' ? 1 : 600_000)).toISOString(),
            },
          })),
        };
        const requests: string[][] = [];
        const result = await refreshExpiredReferenceEvidence(report, {
          targetOrg: 'alias',
          apiVersion: '67.0',
          now,
          provider: {
            resolve: async (references, org, version) => {
              requests.push([...references]);
              expect([org, version]).to.deep.equal(['alias', '67.0']);
              return {
                target: {
                  ...target,
                  orgId: mode === 'different-org' ? 'other' : target.orgId,
                  principal: mode === 'different-user' ? 'other' : target.principal,
                  apiVersion: mode === 'different-api' ? '68.0' : target.apiVersion,
                },
                observations:
                  mode === 'missing'
                    ? []
                    : [
                        {
                          ...report.observations[0],
                          reason: 'Refreshed',
                          evidence: {
                            ...report.observations[0].evidence!,
                            observedAt: new Date(mode === 'stale' ? now - 600_000 : now).toISOString(),
                          },
                        },
                      ],
              };
            },
          },
        });
        expect(requests, mode).to.deep.equal([['CustomObject:Old']]);
        expect(result.target).to.deep.equal(target);
        expect(result.observations[0].reason, mode).to.equal(
          ['valid', 'stale'].includes(mode) ? 'Refreshed' : 'Observed'
        );
        expect(result.observations.slice(1)).to.deep.equal(report.observations.slice(1));
      })
    );
  });

  it('refreshes a slow analysis before projection and still rejects stale replacement evidence', async () => {
    await Promise.all(
      [false, true].map(async (remainsStale) => {
        const builder = new DependencyGraphBuilder();
        builder.addComponents([
          {
            type: 'ApexClass',
            name: 'Consumer',
            filePath: '/tmp/Consumer.cls',
            dependencies: new Set(['CustomObject:Account']),
            dependents: new Set(),
            priorityBoost: 0,
          },
        ]);
        let calls = 0;
        const target = { orgId: 'org', principal: 'user', apiVersion: '67.0' };
        const result = await resolveAnalysisReferences(builder.build(), {
          targetOrg: 'alias',
          apiVersion: '67.0',
          provider: {
            resolve: async () => {
              calls++;
              return {
                target,
                observations: [
                  {
                    reference: 'CustomObject:Account',
                    status: 'target-present',
                    reason: 'Observed',
                    evidence: {
                      ...target,
                      resolver: 'test',
                      source: 'describe',
                      completeness: 'positive-only',
                      observedAt: new Date(Date.now() - (calls === 1 || remainsStale ? 600_000 : 0)).toISOString(),
                    },
                  },
                ],
              };
            },
          },
        });
        expect(calls).to.equal(2);
        expect(result.executionGraph!.get('ApexClass:Consumer')!.has('CustomObject:Account')).to.equal(remainsStale);
        expect(result.graph.get('ApexClass:Consumer')!.has('CustomObject:Account')).to.equal(true);
      })
    );
  });
});
