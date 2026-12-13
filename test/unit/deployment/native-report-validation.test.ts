import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { describe, it, beforeEach, afterEach } from 'mocha';
import { expect } from 'chai';
import { scanReports } from '../../../src/services/scanners/report-scanner.js';
import { DependencyGraphBuilder } from '../../../src/dependencies/dependency-graph-builder.js';
import {
  nativePageCandidates,
  NativePageReferenceProvider,
} from '../../../src/deployment/native-page-reference-provider.js';
import { nativePageArtifacts } from '../../../src/deployment/native-page-artifacts.js';
import { resolveAnalysisReferences } from '../../../src/analysis/reference-resolution-service.js';
import type { ReferenceResolutionProvider } from '../../../src/types/reference-resolution.js';

describe('Native validation of existing report columns', () => {
  let root: string;
  const node = 'Report:Sales/Nested/Summary';
  const xml =
    '<Report><reportType>Orders__c</reportType><columns><field>Order$Status</field></columns><columns><field>Order$Private__c</field></columns></Report>';
  const ref = 'ReportColumn:Orders__c:Order%24Status';
  const base: ReferenceResolutionProvider = {
    resolve: async (refs) => ({
      target: { orgId: 'org', principal: 'user', apiVersion: '67.0' },
      observations: refs.map((reference) => ({ reference, status: 'target-unknown', reason: 'unsupported' })),
    }),
  };
  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'sd-reports-'));
    await mkdir(path.join(root, 'reports/Sales/Nested'), { recursive: true });
    await writeFile(path.join(root, 'reports/Sales/Nested/Summary.report-meta.xml'), xml);
  });
  afterEach(async () => rm(root, { recursive: true, force: true }));
  async function analysis() {
    const builder = new DependencyGraphBuilder();
    const components = await scanReports(root, [], () => false);
    builder.addComponent(components[0]);
    return builder.build();
  }
  it('preserves the exact report, folder, report type and custom fields', async () => {
    const input = await analysis();
    const candidates = nativePageCandidates(input);
    expect(candidates.map((c) => c.references)).to.deep.equal([[ref]]);
    const provider = new NativePageReferenceProvider(candidates, base, async (sources) => {
      expect(nativePageArtifacts(sources[0], 'a'.repeat(24))).to.deep.equal([
        {
          name: 'Sales/Nested/Summary',
          type: 'Report',
          relativePath: path.join('main', 'default', 'reports', 'Sales', 'Nested', 'Summary.report-meta.xml'),
          xml,
        },
      ]);
      return { succeeded: true, jobId: 'job' };
    });
    const result = await resolveAnalysisReferences(input, { provider, targetOrg: 'org', apiVersion: '67.0' });
    expect([...result.executionGraph!.get(node)!]).to.have.members([
      'ReportType:Orders',
      'ReportFolder:Sales/Nested',
      'ReportSchema:Orders__c',
      'ReportColumn:Orders__c:Order%24Private__c',
    ]);
  });
  it('rejects traversal, changed sources and ambiguous observations', async () => {
    expect(() => nativePageArtifacts({ nodeId: 'Report:../Other', xml }, 'a'.repeat(24))).to.throw();
    const input = await analysis();
    const candidates = nativePageCandidates(input);
    const provider = new NativePageReferenceProvider(
      candidates,
      {
        resolve: async () => ({
          target: { orgId: 'org', principal: 'user', apiVersion: '67.0' },
          observations: [{ reference: ref, status: 'ambiguous', reason: 'duplicate' }],
        }),
      },
      async () => ({ succeeded: true, jobId: 'job' })
    );
    const result = await resolveAnalysisReferences(input, { provider, targetOrg: 'org', apiVersion: '67.0' });
    expect(result.executionGraph!.get(node)!.has(ref)).to.equal(true);
    await writeFile(input.components.get(node)!.filePath, xml + ' ');
    let message = '';
    try {
      await provider.assertSourcesUnchanged();
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).to.include('changed');
  });
});
