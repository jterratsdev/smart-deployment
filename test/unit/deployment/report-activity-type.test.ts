import { expect } from 'chai';
import { describe, it } from 'mocha';
import { bindReportFieldPath } from '../../../src/deployment/target-report-field-path.js';

describe('Activity report type field', () => {
  it('maps ActivityType to both concrete Type fields while retaining the Activity prerequisite', async () => {
    await Promise.all(
      ['valid', 'missing-event', 'subtype-only', 'duplicate', 'wrong-entity'].map(async (mode) => {
        const result = await bindReportFieldPath(
          'Activity.ActivityType',
          mode === 'wrong-entity' ? 'Task.Type' : 'Activity.ActivityType',
          async (name) => {
            if (name === 'Activity' || (name === 'Event' && mode === 'missing-event')) return undefined;
            return {
              name,
              fields:
                mode === 'duplicate'
                  ? [{ name: 'Type' }, { name: 'Type' }]
                  : [{ name: mode === 'subtype-only' ? 'TaskSubtype' : 'Type' }],
            };
          }
        );
        expect(result.status, mode).to.equal(
          mode === 'valid' ? 'target-present' : mode === 'duplicate' ? 'ambiguous' : 'target-unknown'
        );
        if (result.status === 'target-present')
          expect(result.boundReferences).to.have.members([
            'CustomObject:Activity',
            'CustomField:Activity.ActivityType',
            'CustomObject:Task',
            'CustomField:Task.Type',
            'CustomObject:Event',
            'CustomField:Event.Type',
          ]);
      })
    );
  });
});
