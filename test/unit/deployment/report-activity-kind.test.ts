import { expect } from 'chai';
import { describe, it } from 'mocha';
import { createTargetReportSchemaObserver } from '../../../src/deployment/target-report-schema-observer.js';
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

describe('Activity report kind discriminator', () => {
  it('binds TASK to both concrete activity identities only for the native Activity schema', async () => {
    await Promise.all(
      ['valid', 'wrong-type', 'wrong-root', 'wrong-column', 'custom', 'missing-event', 'duplicate-id'].map(
        async (mode) => {
          const reportType = mode === 'wrong-type' ? 'OtherActivity' : 'Activity';
          const observer = createTargetReportSchemaObserver(
            async () => ({
              attributes: { reportType },
              reportMetadata: { reportType: { type: reportType } },
              reportTypeMetadata: {
                objectRelationships: [{ primaryEntityField: mode === 'wrong-root' ? 'OTHER_ID' : 'ACTIVITY_ID' }],
                categories: [
                  {
                    columns: {
                      ACTIVITY_ID: { entityColumnName: 'Activity.Id', fullyQualifiedName: 'Activity.Id' },
                      TASK: {
                        dataType: 'boolean',
                        isCustom: mode === 'custom',
                        isLookup: false,
                        entityColumnName: 'Activity.IsTask',
                        fullyQualifiedName: mode === 'wrong-column' ? 'Activity.Other' : 'Activity.IsTask',
                      },
                    },
                  },
                ],
              },
            }),
            async (name) => {
              if (name === 'Activity' || (name === 'Event' && mode === 'missing-event')) return undefined;
              return { name, fields: mode === 'duplicate-id' ? [{ name: 'Id' }, { name: 'Id' }] : [{ name: 'Id' }] };
            }
          );
          const result = await observer(`ReportColumn:${reportType}:TASK`, evidence);
          expect(result.status, mode).to.equal(
            mode === 'valid' ? 'target-present' : mode === 'duplicate-id' ? 'ambiguous' : 'target-unknown'
          );
          if (result.status === 'target-present')
            expect(result.boundReferences).to.have.members([
              'CustomObject:Activity',
              'CustomField:Activity.Id',
              'CustomField:Activity.IsTask',
              'CustomObject:Task',
              'CustomField:Task.Id',
              'CustomObject:Event',
              'CustomField:Event.Id',
            ]);
        }
      )
    );
  });
});
