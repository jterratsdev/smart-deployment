import { expect } from 'chai';
import { describe, it } from 'mocha';
import { createTargetReportSchemaObserver } from '../../../src/deployment/target-report-schema-observer.js';
import type { ReferenceEvidence } from '../../../src/types/reference-resolution.js';

const evidence: ReferenceEvidence = {
  orgId: '00D123',
  principal: '005123',
  apiVersion: '67.0',
  resolver: 'test',
  source: 'test',
  observedAt: '2026-12-03T00:00:00.000Z',
  completeness: 'positive-only',
};

describe('Computed standard report columns', () => {
  it('binds CaseList OPEN to verified Case status fields without accepting arbitrary computed columns', async () => {
    await Promise.all(
      ['valid', 'wrong-type', 'custom', 'wrong-root', 'wrong-closed', 'missing-status', 'other-column'].map(
        async (mode) => {
          const reportType = mode === 'wrong-type' ? 'OtherCases' : 'CaseList';
          const observer = createTargetReportSchemaObserver(
            async () => ({
              attributes: { reportType },
              reportMetadata: { reportType: { type: reportType } },
              reportTypeMetadata: {
                objectRelationships: [{ primaryEntityField: 'CASE_ID' }],
                categories: [
                  {
                    columns: {
                      CASE_ID: {
                        entityColumnName: 'Case.Id',
                        fullyQualifiedName: mode === 'wrong-root' ? 'Contact.Id' : 'Case.Id',
                      },
                      OPEN: { dataType: 'boolean', isCustom: mode === 'custom', isLookup: false },
                      CLOSED: {
                        dataType: 'boolean',
                        entityColumnName: mode === 'wrong-closed' ? 'Case.Other' : 'Case.IsClosed',
                        fullyQualifiedName: 'Case.IsClosed',
                      },
                      OTHER: { dataType: 'boolean', isCustom: false, isLookup: false },
                    },
                  },
                ],
              },
            }),
            async (name) => ({
              name,
              fields: [
                { name: 'Id' },
                { name: 'IsClosed' },
                ...(mode === 'missing-status' ? [] : [{ name: 'Status' }]),
              ],
            })
          );
          const result = await observer(
            `ReportColumn:${reportType}:${mode === 'other-column' ? 'OTHER' : 'OPEN'}`,
            evidence
          );
          expect(result.status, mode).to.equal(mode === 'valid' ? 'target-present' : 'target-unknown');
          if (result.status === 'target-present')
            expect(result.boundReferences).to.have.members([
              'CustomObject:Case',
              'CustomField:Case.Id',
              'CustomField:Case.IsClosed',
              'CustomField:Case.Status',
            ]);
        }
      )
    );
  });

  it('requires the exact root, input column and described fields for native periods', async () => {
    await Promise.all(
      [
        'valid',
        'missing',
        'wrong-input',
        'duplicate',
        'wrong-root',
        'custom',
        'lookup',
        'wrong-type',
        'wrong-report',
      ].map(async (mode) => {
        const path = (field: string) => ({ entityColumnName: field, fullyQualifiedName: field });
        const reportType = mode === 'wrong-report' ? 'Other' : 'Opportunity';
        const input = path(mode === 'wrong-input' ? 'Opportunity.CreatedDate' : 'Opportunity.CloseDate');
        const observer = createTargetReportSchemaObserver(
          async () => ({
            attributes: { reportType },
            reportMetadata: { reportType: { type: reportType } },
            reportTypeMetadata: {
              objectRelationships: [{ primaryEntityField: mode === 'wrong-root' ? 'OTHER' : 'OPPORTUNITY_ID' }],
              categories: [
                {
                  columns: {
                    OPPORTUNITY_ID: path('Opportunity.Id'),
                    CLOSE_DATE: input,
                    CLOSE_MONTH: {
                      dataType: mode === 'wrong-type' ? 'double' : 'date',
                      isCustom: mode === 'custom',
                      isLookup: mode === 'lookup',
                    },
                  },
                },
                ...(mode === 'duplicate' ? [{ columns: Object.fromEntries([['CLOSE_DATE', input]]) }] : []),
              ],
            },
          }),
          async (name) => ({
            name,
            fields: mode === 'missing' ? [{ name: 'Id' }] : [{ name: 'Id' }, { name: 'CloseDate' }],
          })
        );
        const result = await observer(`ReportColumn:${reportType}:CLOSE_MONTH`, evidence);
        expect(result.status, mode).to.equal(mode === 'valid' ? 'target-present' : 'target-unknown');
        if (result.status === 'target-present')
          expect(result.boundReferences).to.include.members([
            'CustomField:Opportunity.Id',
            'CustomField:Opportunity.CloseDate',
          ]);
      })
    );
  });
});
