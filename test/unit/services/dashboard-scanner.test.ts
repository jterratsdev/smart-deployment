import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { expect } from 'chai';
import { afterEach, beforeEach, describe, it } from 'mocha';
import { scanAdditionalMetadata } from '../../../src/services/scanners/additional-metadata-scanner.js';
import { WaveManifestService } from '../../../src/deployment/wave-manifest-service.js';
import { resolveLocalReportColumns } from '../../../src/services/scanners/report-column-reference-resolver.js';

describe('Dashboard and folder inventory', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'sd-dashboard-inventory-'));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });
  async function source(name: string, xml: string): Promise<void> {
    const file = path.join(root, 'dashboards', name);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, xml);
  }

  it('preserves folder-qualified identities and report, column, user and navigation prerequisites in manifests', async () => {
    const xml = `<Dashboard><title>Summary</title><dashboardType>SpecifiedUser</dashboardType>
      <owner>owner@example.invalid</owner><runningUser>runner@example.invalid</runningUser>
      <leftSection><components><componentType>Table</componentType><report>Sales/Revenue</report>
      <dashboardTableColumn><column>AMOUNT</column></dashboardTableColumn>
      <drillDownUrl>/reports/view</drillDownUrl></components></leftSection></Dashboard>`;
    await Promise.all(
      ['Sales/Summary', 'Sales/dashboards/Summary', 'Service/Summary'].map((name) =>
        source(`${name}.dashboard-meta.xml`, xml)
      )
    );
    await source('Sales.dashboardFolder-meta.xml', '<DashboardFolder><name>Sales</name></DashboardFolder>');
    const errors: string[] = [];
    const components = await scanAdditionalMetadata(root, errors, () => false);
    expect(errors).to.deep.equal([]);
    expect(components).to.have.length(4);
    expect([...components.find((c) => c.name === 'Sales/Summary')!.dependencies]).to.have.members([
      'DashboardFolder:Sales',
      'Report:Sales/Revenue',
      'DashboardUser:owner%40example.invalid',
      'DashboardUser:runner%40example.invalid',
      'DashboardReportColumn:Sales%2FRevenue:AMOUNT',
      'DashboardNavigation:%2Freports%2Fview',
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
    for (const name of ['Sales/Summary', 'Sales/dashboards/Summary', 'Service/Summary']) {
      expect(text).to.include(`<members>${name}</members>`);
    }
    expect(text).to.include('<name>Dashboard</name>');
    expect(text).to.include('<name>DashboardFolder</name>');
  });

  it('binds active formulas and buckets only to their exact report and retains their input fields', async () => {
    await source(
      'Sales/Summary.dashboard-meta.xml',
      `<Dashboard><title>Summary</title><dashboardType>SpecifiedUser</dashboardType><runningUser>runner@example.invalid</runningUser>
      <leftSection><components><componentType>Table</componentType><report>Sales/Revenue</report>
      <dashboardTableColumn><column>FORMULA1</column></dashboardTableColumn>
      <dashboardTableColumn><column>Bucket1</column></dashboardTableColumn>
      <dashboardTableColumn><column>Unknown</column></dashboardTableColumn>
      </components></leftSection></Dashboard>`
    );
    const report = path.join(root, 'reports/Sales/Revenue.report-meta.xml');
    await mkdir(path.dirname(report), { recursive: true });
    await writeFile(
      report,
      `<Report><reportType>Opportunity</reportType>
      <aggregates><isActive>true</isActive><developerName>FORMULA1</developerName><calculatedFormula>WON:SUM/CLOSED:SUM</calculatedFormula></aggregates>
      <buckets><developerName>Bucket1</developerName><sourceColumnName>AMOUNT</sourceColumnName></buckets></Report>`
    );
    const errors: string[] = [];
    const components = await scanAdditionalMetadata(root, errors, () => false);
    expect(errors).to.deep.equal([]);
    const local = components.find((c) => c.type === 'Report')!;
    expect([...local.dependencies]).to.include.members([
      'ReportColumn:Opportunity:WON',
      'ReportColumn:Opportunity:CLOSED',
      'ReportColumn:Opportunity:AMOUNT',
    ]);
    const dashboard = components.find((c) => c.type === 'Dashboard')!;
    const deps = (reports: typeof components) => [
      ...resolveLocalReportColumns([dashboard, ...reports])[0].dependencies,
    ];
    expect(deps([local])).to.have.members([
      'DashboardUser:runner%40example.invalid',
      'Report:Sales/Revenue',
      'DashboardFolder:Sales',
      'DashboardReportColumn:Sales%2FRevenue:Unknown',
    ]);
    for (const reports of [[], [local, local], [{ ...local, name: 'Other/Revenue' }]])
      expect(deps(reports)).to.include.members([
        'DashboardReportColumn:Sales%2FRevenue:FORMULA1',
        'DashboardReportColumn:Sales%2FRevenue:Bucket1',
      ]);
  });

  it('retains parent folders and sharing principals while honoring ignores', async () => {
    await source(
      'Sales/Regional.dashboardFolder-meta.xml',
      `<DashboardFolder><folderShares>
      <sharedTo>reader@example.invalid</sharedTo><sharedToType>User</sharedToType></folderShares></DashboardFolder>`
    );
    await source('Sales/Ignored.dashboard-meta.xml', '<Dashboard/>');
    const errors: string[] = [];
    const components = await scanAdditionalMetadata(root, errors, (file) => file.includes('Ignored'));
    expect(errors).to.deep.equal([]);
    expect(components).to.have.length(1);
    expect([...components[0].dependencies]).to.have.members([
      'DashboardFolder:Sales',
      'DashboardFolderShare:User:reader%40example.invalid',
    ]);
  });

  it('reports malformed dashboards, unqualified identities and invalid folder roots or shares', async () => {
    await source('Sales/Bad.dashboard-meta.xml', '<Dashboard/>');
    await source(
      'Unqualified.dashboard-meta.xml',
      '<Dashboard><title>Summary</title><dashboardType>LoggedInUser</dashboardType></Dashboard>'
    );
    await source('Bad.dashboardFolder-meta.xml', '<ReportFolder/>');
    await source(
      'Incomplete.dashboardFolder-meta.xml',
      '<DashboardFolder><folderShares><sharedToType>User</sharedToType></folderShares></DashboardFolder>'
    );
    const errors: string[] = [];
    expect(await scanAdditionalMetadata(root, errors, () => false)).to.deep.equal([]);
    expect(errors).to.have.length(4);
  });
});
