import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { expect } from 'chai';
import { afterEach, beforeEach, describe, it } from 'mocha';
import { scanAdditionalMetadata } from '../../../src/services/scanners/additional-metadata-scanner.js';
import { WaveManifestService } from '../../../src/deployment/wave-manifest-service.js';

describe('Report and folder inventory', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'sd-report-inventory-'));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });
  async function source(name: string, xml: string): Promise<void> {
    const file = path.join(root, 'reports', name);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, xml);
  }

  it('does not require a deployable folder for public reports while retaining other folder dependencies', async () => {
    const folders = ['unfiled$public', 'unfiled$public/Child', 'Sales/unfiled$public', 'unfiled$publicOther'];
    await Promise.all(
      folders.map((folder) =>
        source(`${folder}/Summary.report-meta.xml`, '<Report><reportType>Opportunity</reportType></Report>')
      )
    );
    const errors: string[] = [];
    const components = await scanAdditionalMetadata(root, errors, () => false);
    expect(errors).to.deep.equal([]);
    expect(components).to.have.length(4);
    for (const folder of folders) {
      const report = components.find((component) => component.name === `${folder}/Summary`)!;
      expect([...report.dependencies]).to.have.members([
        'ReportSchema:Opportunity',
        ...(folder === 'unfiled$public' ? [] : [`ReportFolder:${folder}`]),
      ]);
    }
  });

  it('keeps folder-qualified identities, custom schemas and unresolved column/formula references', async () => {
    const xml = `<Report><reportType>Accounts__c</reportType><columns><field>Account$Name</field></columns>
      <aggregates><developerName>FORMULA1</developerName><calculatedFormula>PARENTGROUPVAL(RowCount, ROW_GRAND_SUMMARY)</calculatedFormula></aggregates></Report>`;
    await source('Sales/Summary.report-meta.xml', xml);
    await source('Sales/reports/Summary.report-meta.xml', xml);
    await source('Service/Summary.report-meta.xml', xml);
    await source('Sales.reportFolder-meta.xml', '<ReportFolder><name>Sales</name></ReportFolder>');
    const errors: string[] = [];
    const components = await scanAdditionalMetadata(root, errors, () => false);
    expect(errors).to.deep.equal([]);
    const report = components.find((c) => c.name === 'Sales/Summary')!;
    expect([...report.dependencies]).to.have.members([
      'ReportFolder:Sales',
      'ReportType:Accounts',
      'ReportSchema:Accounts__c',
      'ReportColumn:Accounts__c:Account%24Name',
      'ReportFormula:Sales%2FSummary:Accounts__c:FORMULA1',
    ]);
    const componentMap = new Map(components.map((c) => [`${c.type}:${c.name}`, c]));
    const manifest = await new WaveManifestService().generateManifest({
      baseDir: root,
      waveNumber: 1,
      components: [...componentMap.keys()],
      componentMap,
      apiVersion: '67.0',
    });
    const text = await readFile(manifest, 'utf8');
    expect(text).to.include('<members>Sales/Summary</members>');
    expect(text).to.include('<members>Service/Summary</members>');
    expect(text).to.include('<members>Sales/reports/Summary</members>');
    expect(text).to.include('<name>ReportFolder</name>');
  });

  it('retains parent folders and explicit principal dependencies while honoring ignores', async () => {
    await source(
      'Sales/Regional.reportFolder-meta.xml',
      `<ReportFolder><folderShares>
      <sharedTo>reader@example.invalid</sharedTo><sharedToType>User</sharedToType></folderShares></ReportFolder>`
    );
    await source('Sales/Ignored.report-meta.xml', '<Report><reportType>Opportunity</reportType></Report>');
    const components = await scanAdditionalMetadata(root, [], (file) => file.includes('Ignored'));
    expect(components).to.have.length(1);
    expect([...components[0].dependencies]).to.have.members([
      'ReportFolder:Sales',
      'ReportFolderShare:User:reader%40example.invalid',
    ]);
  });

  it('extracts summary formula columns while retaining unsupported and row-level formulas', async () => {
    await source(
      'Sales/Formulas.report-meta.xml',
      `<Report><reportType>Opportunity</reportType>
      <aggregates><developerName>RATE</developerName><calculatedFormula>WON:SUM/CLOSED:SUM</calculatedFormula></aggregates>
      <aggregates><developerName>COUNT</developerName><calculatedFormula>RowCount</calculatedFormula></aggregates>
      <aggregates><developerName>UNKNOWN</developerName><calculatedFormula>WON:SUM + UNKNOWN()</calculatedFormula></aggregates>
      <customDetailFormulas><developerName>DETAIL</developerName><formula>RowCount</formula></customDetailFormulas>
      </Report>`
    );
    const errors: string[] = [];
    const components = await scanAdditionalMetadata(root, errors, () => false);
    expect(errors).to.deep.equal([]);
    expect([...components[0].dependencies]).to.have.members([
      'ReportFolder:Sales',
      'ReportSchema:Opportunity',
      'ReportColumn:Opportunity:WON',
      'ReportColumn:Opportunity:CLOSED',
      'ReportFormula:Sales%2FFormulas:Opportunity:UNKNOWN',
      'ReportFormula:Sales%2FFormulas:Opportunity:DETAIL',
    ]);
  });

  it('reports malformed source and incomplete folder shares instead of making dependency-free nodes', async () => {
    await source('Sales/Bad.report-meta.xml', '<Report/>');
    await source(
      'Bad.reportFolder-meta.xml',
      '<ReportFolder><folderShares><sharedToType>User</sharedToType></folderShares></ReportFolder>'
    );
    const errors: string[] = [];
    expect(await scanAdditionalMetadata(root, errors, () => false)).to.deep.equal([]);
    expect(errors).to.have.length(2);
  });
});
