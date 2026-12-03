import { expect } from 'chai';
import { describe, it } from 'mocha';
import { SfTargetReferenceProvider } from '../../../src/deployment/sf-target-reference-provider.js';
import { buildExecutionProjection } from '../../../src/dependencies/reference-resolution.js';
import type { DependencyGraph } from '../../../src/types/dependency.js';
import type { TargetReportSchemaDescribe } from '../../../src/deployment/target-report-schema-observer.js';

const now = '2026-12-03T00:00:00.000Z';
function provider(reportSchema: TargetReportSchemaDescribe): SfTargetReferenceProvider {
  return new SfTargetReferenceProvider({
    now: () => now,
    connect: async () => ({
      identity: async () => ({ orgId: '00D123', principal: '005123' }),
      describe: async (name) => ({ name, fields: [] }),
      tabs: async () => [],
      matchingRules: async () => ({ records: [], done: true }),
      reportSchema,
    }),
  });
}

describe('Analytics report schema evidence', () => {
  it('resolves exact identities without discarding local schemas or unbound columns', async () => {
    const resolver = provider(async (name) => ({
      attributes: { reportType: name },
      reportMetadata: { reportType: { type: name } },
      reportTypeMetadata: { categories: [] },
    }));
    const result = await resolver.resolve(['ReportSchema:Accounts__c', 'ReportSchema:Opportunity'], 'org', '67.0');
    expect(result.observations.every((o) => o.status === 'target-present')).to.equal(true);
    const graph: DependencyGraph = new Map([
      [
        'Report:Sales/Accounts',
        new Set(['ReportSchema:Accounts__c', 'ReportType:Accounts', 'ReportColumn:Accounts__c:NAME']),
      ],
      ['ReportType:Accounts', new Set()],
    ]);
    expect([
      ...buildExecutionProjection(graph, result, { target: result.target!, now }).graph.get('Report:Sales/Accounts')!,
    ]).to.have.members(['ReportType:Accounts', 'ReportColumn:Accounts__c:NAME']);
    expect(result.observations[0].evidence?.source).to.equal('/services/data/v67.0/analytics/reportTypes/Accounts__c');
  });

  it('keeps mismatched, incomplete and unavailable schemas unknown', async () => {
    await Promise.all(
      ['attributes', 'metadata', 'categories', 'unavailable'].map(async (mode) => {
        const result = await provider(async (name) => {
          if (mode === 'unavailable') throw new Error('not visible');
          return {
            attributes: { reportType: mode === 'attributes' ? 'Other' : name },
            reportMetadata: { reportType: { type: mode === 'metadata' ? 'Other' : name } },
            reportTypeMetadata: mode === 'categories' ? {} : { categories: [] },
          };
        }).resolve(['ReportSchema:Opportunity'], 'org', '67.0');
        expect(result.observations[0].status, mode).to.equal('target-unknown');
      })
    );
  });

  it('does not query generated, unsafe identities or reuse evidence across targets', async () => {
    let calls = 0;
    const resolver = provider(async (name) => {
      if (++calls > 1) throw new Error('unavailable');
      return {
        attributes: { reportType: name },
        reportMetadata: { reportType: { type: name } },
        reportTypeMetadata: { categories: [] },
      };
    });
    const invalid = await resolver.resolve(
      ['ReportSchema:CustomEntity%24Property__c', 'ReportSchema:../Opportunity'],
      'org',
      '67.0'
    );
    expect(invalid.observations.every((o) => o.status === 'target-unknown')).to.equal(true);
    expect(calls).to.equal(0);
    expect((await resolver.resolve(['ReportSchema:Opportunity'], 'one', '67.0')).observations[0].status).to.equal(
      'target-present'
    );
    expect((await resolver.resolve(['ReportSchema:Opportunity'], 'two', '67.0')).observations[0].status).to.equal(
      'target-unknown'
    );
  });
});
