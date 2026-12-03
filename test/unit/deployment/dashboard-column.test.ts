import { expect } from 'chai';
import { describe, it } from 'mocha';
import {
  createTargetDashboardColumnObserver,
  type TargetSavedReport,
} from '../../../src/deployment/target-dashboard-column-observer.js';
import type { ReferenceEvidence } from '../../../src/types/reference-resolution.js';

const evidence: ReferenceEvidence = {
  orgId: '00D123',
  principal: '005123',
  apiVersion: '67.0',
  resolver: 'test',
  source: 'report describe',
  observedAt: '2026-12-03T00:00:00.000Z',
  completeness: 'positive-only',
};
const saved: TargetSavedReport = {
  fullName: 'Sales/Summary',
  id: '00O000000000001AAA',
  reportMetadata: { id: '00O000000000001AAA', developerName: 'Summary', reportType: { type: 'Opportunity' } },
};
const ref = 'DashboardReportColumn:Sales%2FSummary:AMOUNT';

describe('Dashboard report column resolution', () => {
  it('binds exact report identity to the existing column resolver and preserves field prerequisites', async () => {
    let calls = 0;
    const observe = createTargetDashboardColumnObserver(
      async (name) => {
        expect(name).to.equal(saved.fullName);
        calls++;
        return saved;
      },
      async (reference, received) => {
        expect(reference).to.equal('ReportColumn:Opportunity:AMOUNT');
        expect(received).to.equal(evidence);
        return {
          reference,
          evidence: received,
          status: 'target-present',
          reason: 'Verified test schema',
          boundReferences: ['CustomField:Opportunity.Amount'],
        };
      }
    );
    const results = await Promise.all([observe(ref, evidence), observe(ref, evidence)]);
    expect(calls).to.equal(1);
    expect(results[0]).to.include({ reference: ref, status: 'target-present' });
    expect(results[0].boundReferences).to.deep.equal(['CustomField:Opportunity.Amount']);
  });

  it('rejects wrong report identity, missing schema and unavailable evidence before column resolution', async () => {
    const invalid: Array<TargetSavedReport | undefined> = [
      undefined,
      { ...saved, fullName: 'Other/Summary' },
      { ...saved, id: 'invalid' },
      { ...saved, reportMetadata: { ...saved.reportMetadata, id: '00O000000000002AAA' } },
      { ...saved, reportMetadata: { ...saved.reportMetadata, developerName: 'Other' } },
      { ...saved, reportMetadata: { ...saved.reportMetadata, reportType: undefined } },
    ];
    await Promise.all(
      invalid.map(async (item) => {
        const observe = createTargetDashboardColumnObserver(
          async () => item,
          async () => {
            throw new Error('Unexpected schema lookup');
          }
        );
        expect((await observe(ref, evidence)).status).to.equal('target-unknown');
      })
    );
  });

  it('retains unknown columns, formulas and buckets instead of accepting a report alone', async () => {
    const observe = createTargetDashboardColumnObserver(
      async () => saved,
      async (reference) => ({ reference, status: 'target-unknown', reason: 'Unverified test schema', evidence })
    );
    await Promise.all(
      ['AMOUNT', 'FORMULA1', 'BucketField_123'].map(async (column) => {
        expect((await observe(`DashboardReportColumn:Sales%2FSummary:${column}`, evidence)).status).to.equal(
          'target-unknown'
        );
      })
    );
  });

  it('does not look up malformed references and handles inaccessible reports', async () => {
    let calls = 0;
    const observe = createTargetDashboardColumnObserver(
      async () => {
        calls++;
        throw new Error('Not visible');
      },
      async (reference) => ({ reference, status: 'target-present', reason: 'Verified test schema', evidence })
    );
    await Promise.all(
      [
        'DashboardReportColumn:%XX:AMOUNT',
        'DashboardReportColumn:Summary:AMOUNT',
        'DashboardReportColumn:Sales%2F..%2FSummary:AMOUNT',
        'DashboardReportColumn:Sales%2FSummary:%20',
      ].map(async (reference) => {
        expect((await observe(reference, evidence)).status).to.equal('target-unknown');
      })
    );
    expect(calls).to.equal(0);
    expect((await observe(ref, evidence)).status).to.equal('target-unknown');
    expect(calls).to.equal(1);
  });
});
