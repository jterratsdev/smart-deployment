import { expect } from 'chai';
import { describe, it } from 'mocha';
import { bindReportFieldPath } from '../../../src/deployment/target-report-field-path.js';
import { createTargetReportColumnObserver } from '../../../src/deployment/target-report-column-observer.js';
import type { ReferenceEvidence } from '../../../src/types/reference-resolution.js';

const evidence: ReferenceEvidence = {
  orgId: 'org',
  principal: 'user',
  apiVersion: '67.0',
  resolver: 'test',
  source: 'test',
  observedAt: '2026-12-04T00:00:00.000Z',
  completeness: 'positive-only',
};

describe('Partner report name aliases', () => {
  it('binds report Name to the observed display field regardless of owner', async () => {
    await Promise.all(
      ['PartnerMarketingBudget', 'PartnerFundRequest', 'PartnerFundClaim', 'OtherObject'].map(async (owner) => {
        const schema = async (name: string) => ({ name, fields: [{ name: 'Title', nameField: true }] });
        const field = await bindReportFieldPath(`${owner}.Name`, `${owner}.Name`, schema);
        expect(field.status).to.equal('target-present');
        if (field.status === 'target-present')
          expect(field.boundReferences).to.have.members([`CustomObject:${owner}`, `CustomField:${owner}.Title`]);
        const observer = createTargetReportColumnObserver(schema);
        const result = await observer(`ReportTypeColumn:Report:${owner}:Name`, evidence);
        expect(result.status).to.equal('target-present');
        expect(result.boundReferences).to.have.members([`CustomObject:${owner}`, `CustomField:${owner}.Title`]);
      })
    );
  });
  it('keeps mismatched owners, unmarked titles and duplicate name fields unresolved', async () => {
    await Promise.all(
      ['other-owner', 'unmarked', 'duplicate', 'other-name-field'].map(async (mode) => {
        const owner = mode === 'other-owner' ? 'OtherObject' : 'PartnerFundRequest';
        const result = await bindReportFieldPath(`${owner}.Name`, `${owner}.Name`, async (name) => ({
          name: mode === 'other-owner' ? 'DifferentObject' : name,
          fields: [
            { name: 'Title', nameField: mode !== 'unmarked' },
            ...(mode === 'duplicate' ? [{ name: 'Title', nameField: true }] : []),
            ...(mode === 'other-name-field' ? [{ name: 'Other', nameField: true }] : []),
          ],
        }));
        expect(result.status, mode).to.equal(
          ['duplicate', 'other-name-field'].includes(mode) ? 'ambiguous' : 'target-unknown'
        );
      })
    );
  });
});
