import { expect } from 'chai';
import { describe, it } from 'mocha';
import { sanitizeReleaseReport } from '../../../src/reports/release-report-sanitizer.js';
import type { ReleaseReportV1 } from '../../../src/types/release-report.js';

function createReport(): ReleaseReportV1 {
  return {
    schemaVersion: '1.1',
    generatedAt: '2026-07-27T12:34:56.000Z',
    command: 'smart-deployment.start',
    targetOrg: '\u001B[31mqa-org\u001B[0m\u0000',
    analysisMode: 'ai_enriched',
    enrichment: {
      status: 'partial',
      warnings: ['Authorization: Bearer secret-token'],
    },
    outcome: 'failed',
    summary: { total: 1, succeeded: 0, failed: 1, skipped: 0, needsReview: 0 },
    phases: [
      {
        id: 'core-metadata',
        route: 'salesforce-metadata',
        operation: 'deploy',
        status: 'failed',
        evidence: [
          {
            tool: 'sf',
            operationId: 'deploy\u0007start',
            deploymentId: '0Af-safe',
            artifact: '/workspace/project/.smart-deployment/logs/deploy.json',
          },
        ],
        remediation: ['Open force://user:password@example.test and retry'],
      },
    ],
    items: [
      {
        phaseId: 'core-metadata',
        metadataType: 'Apex\u0000Class',
        fullName: '\u001B[32mCheckout\u001B[0m',
        route: 'salesforce-metadata',
        operation: 'deploy',
        status: 'failed',
        evidenceReferences: ['/workspace/project/reports/safe.json', '/private/outside/secret.log', '../outside.log'],
        remediation: [`token=${'x'.repeat(1200)}`],
      },
    ],
    reportWarnings: ['client_secret=do-not-emit'],
  };
}

describe('sanitizeReleaseReport', () => {
  it('sanitizes structured postcondition values', () => {
    const sanitized = sanitizeReleaseReport({
      ...createReport(),
      postconditions: [
        {
          code: 'OWD_PROPAGATION_PENDING',
          status: 'observation-unavailable',
          objectName: 'Case\u001b[31m',
          expectedInternalSharingModel: 'Private',
          observedInternalSharingModel: 'token=secret',
          attempts: 2,
          waitedMs: 10,
          errorCategory: 'authentication',
        },
      ],
    });
    expect(sanitized.postconditions?.[0].objectName).to.equal('Case');
    expect(sanitized.postconditions?.[0].observedInternalSharingModel).to.equal('token=[REDACTED]');
  });

  it('redacts credentials and strips ANSI and control characters with length limits', () => {
    const sanitized = sanitizeReleaseReport(createReport(), { projectRoot: '/workspace/project' });
    const serialized = JSON.stringify(sanitized);

    expect(sanitized.targetOrg).to.equal('qa-org');
    expect(sanitized.items[0]).to.include({ metadataType: 'ApexClass', fullName: 'Checkout' });
    expect(sanitized.phases[0].evidence?.[0].operationId).to.equal('deploystart');
    expect(serialized).not.to.include('secret-token');
    expect(serialized).not.to.include('do-not-emit');
    expect(serialized).not.to.include('force://');
    expect(serialized).not.to.include(String.fromCharCode(27));
    expect(serialized).not.to.include(String.fromCharCode(0));
    expect(sanitized.items[0].remediation?.[0].length).to.be.at.most(1000);
  });

  it('keeps only validated project-relative artifact references', () => {
    const sanitized = sanitizeReleaseReport(createReport(), { projectRoot: '/workspace/project' });

    expect(sanitized.phases[0].evidence?.[0].artifact).to.equal('.smart-deployment/logs/deploy.json');
    expect(sanitized.items[0].evidenceReferences).to.deep.equal(['reports/safe.json']);
  });

  it('reconstructs the DTO and drops unsupported raw output fields at runtime', () => {
    const unsafe = createReport() as ReleaseReportV1 & {
      stdout: string;
      phases: Array<ReleaseReportV1['phases'][number] & { stderr: string }>;
    };
    unsafe.stdout = 'raw command output';
    unsafe.phases[0].stderr = 'raw provider failure';

    const sanitized = sanitizeReleaseReport(unsafe, { projectRoot: '/workspace/project' });
    const serialized = JSON.stringify(sanitized);

    expect(serialized).not.to.include('raw command output');
    expect(serialized).not.to.include('raw provider failure');
  });

  it('normalizes in-project Windows references and omits external Windows paths', () => {
    const source = createReport();
    source.items[0].evidenceReferences = ['C:\\workspace\\project\\reports\\safe.json', 'D:\\external\\secret.log'];

    const sanitized = sanitizeReleaseReport(source, { projectRoot: 'C:\\workspace\\project' });

    expect(sanitized.items[0].evidenceReferences).to.deep.equal(['reports/safe.json']);
  });

  it('redacts org identities and local paths throughout free-text report fields', () => {
    const source = createReport();
    source.targetOrg = 'engineer@example.test';
    source.items[0].targetOrg = '00D000000000001AAA';
    source.reportWarnings = [
      'Org 00D000000000001 and principal 005000000000001AAA could not read /workspace/project/private.json',
      'Read "C:\\Users\\Jane Doe\\project\\failed.log" or "/home/Jane Doe/project/failed.log"',
      'Retry C:\\Users\\engineer\\failed.log and \\\\server\\share\\failed.log',
    ];
    source.phases[0].remediation = ['Inspect /private/tmp/report.json; contact engineer@example.test'];
    source.items[0].remediation = ['Inspect /custom-root/project/file.cls'];
    source.enrichment.warnings = ['Read /var/log/failed.log'];

    const sanitized = sanitizeReleaseReport(source, { projectRoot: '/workspace/project' });
    const serialized = JSON.stringify(sanitized);

    expect(sanitized.targetOrg).to.equal('[REDACTED-USER]');
    expect(sanitized.items[0].targetOrg).to.equal('[REDACTED-ID]');
    for (const privateValue of [
      'engineer@',
      '00D000',
      '005000',
      '/workspace/',
      'Jane Doe',
      'C:',
      'server',
      '/private/',
      '/custom-root/',
      '/var/',
    ]) {
      expect(serialized).not.to.include(privateValue);
    }
    expect(sanitized.phases[0].evidence?.[0].artifact).to.equal('.smart-deployment/logs/deploy.json');
    expect(source.targetOrg).to.equal('engineer@example.test');
  });

  it('retains diagnostic URLs and deployment identifiers', () => {
    const source = createReport();
    source.reportWarnings = [
      'See https://developer.salesforce.com/docs/example and retry operation 0Af000000000001AAA',
    ];
    const sanitized = sanitizeReleaseReport(source);
    expect(sanitized.reportWarnings).to.deep.equal(source.reportWarnings);
  });
});
