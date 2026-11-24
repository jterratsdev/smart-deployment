import * as path from 'node:path';
import { Logger, SchemaValidator } from '@salesforce/core';
import { expect } from 'chai';
import { describe, it } from 'mocha';
import { ReleaseReportBuilder } from '../../../src/reports/release-report-builder.js';

const validator = new SchemaValidator(
  new Logger({ name: 'ReleaseReportSchema', useMemoryLogger: true }),
  path.resolve('schemas/release-report-1.1.schema.json')
);

function report() {
  return new ReleaseReportBuilder({ now: () => new Date('2026-01-01T00:00:00Z') }).build({
    command: 'smart-deployment.start',
    analysisMode: 'deterministic',
    enrichment: { status: 'skipped' },
    outcome: 'succeeded',
    phases: [{ id: 'core-metadata', route: 'salesforce-metadata', operation: 'deploy', status: 'succeeded' }],
    items: [
      {
        phaseId: 'core-metadata',
        metadataType: 'ApexClass',
        fullName: 'Example',
        route: 'salesforce-metadata',
        operation: 'deploy',
        status: 'succeeded',
      },
    ],
  });
}

describe('Published release report JSON schema', () => {
  it('accepts real builder output and additive 1.x fields', () => {
    expect(() => validator.validateSync({ ...report(), futureAdditiveField: 'allowed' })).not.to.throw();
  });

  it('rejects translated enums, incompatible versions, missing fields and malformed nested records', () => {
    const missingSummary = { ...report(), summary: undefined };
    for (const invalid of [
      { ...report(), outcome: 'exitoso' },
      { ...report(), schemaVersion: '2.0' },
      { ...report(), generatedAt: 'not-a-timestamp' },
      missingSummary,
      { ...report(), summary: { ...report().summary, total: -1 } },
      { ...report(), phases: [{ id: 'core-metadata', status: 'succeeded' }] },
      { ...report(), items: [{ ...report().items[0], operation: 'erase' }] },
    ])
      expect(() => validator.validateSync(invalid)).to.throw();
  });
});
