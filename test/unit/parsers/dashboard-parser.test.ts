import { expect } from 'chai';
import { describe, it } from 'mocha';
import { parseDashboard } from '../../../src/parsers/dashboard-parser.js';

const header =
  '<title>Sales</title><dashboardType>SpecifiedUser</dashboardType><runningUser>runner@example.invalid</runningUser>';

describe('Dashboard source facts', () => {
  it('extracts classic and grid report contexts without interpreting labels or filter values as dependencies', () => {
    const result = parseDashboard(`<Dashboard>${header}<owner>owner@example.invalid</owner>
      <leftSection><components><componentType>Table</componentType><report>Sales/Pipeline</report>
        <dashboardTableColumn><column>AMOUNT</column></dashboardTableColumn>
        <dashboardTableColumn><column>RowCount</column></dashboardTableColumn>
        <header>Unrelated/Label</header><drillDownUrl>/lightning/page/home</drillDownUrl>
      </components></leftSection>
      <dashboardGridLayout><dashboardGridComponents><dashboardComponent>
        <componentType>FlexTable</componentType><report>Service/Cases</report>
        <groupingColumn>STATUS</groupingColumn><secondaryGroupingColumn>OWNER</secondaryGroupingColumn>
        <chartSummary><column>AGE</column></chartSummary>
        <dashboardFilterColumns><column>STATUS</column></dashboardFilterColumns>
        <flexComponentProperties><flexTableColumn><reportColumn>PRIORITY</reportColumn></flexTableColumn></flexComponentProperties>
      </dashboardComponent></dashboardGridComponents></dashboardGridLayout>
      <dashboardFilters><name>Stage</name><dashboardFilterOptions><values>Data/Only</values></dashboardFilterOptions></dashboardFilters>
    </Dashboard>`);
    expect(result.owner).to.equal('owner@example.invalid');
    expect(result.runningUser).to.equal('runner@example.invalid');
    expect(result.components).to.deep.equal([
      { type: 'Table', report: 'Sales/Pipeline', columns: ['AMOUNT'], drillDownUrl: '/lightning/page/home' },
      {
        type: 'FlexTable',
        report: 'Service/Cases',
        columns: ['AGE', 'STATUS', 'PRIORITY', 'OWNER'],
        drillDownUrl: undefined,
      },
    ]);
  });

  it('retains repeated reports in separate components and allows a logged-in-user dashboard', () => {
    const component = '<components><componentType>Metric</componentType><report>Sales/Counts</report></components>';
    const result = parseDashboard(`<Dashboard><title>Counts</title><dashboardType>LoggedInUser</dashboardType>
      <middleSection>${component}${component}</middleSection><rightSection>${component}</rightSection></Dashboard>`);
    expect(result.runningUser).to.equal(undefined);
    expect(result.components.map((widget) => widget.report)).to.deep.equal([
      'Sales/Counts',
      'Sales/Counts',
      'Sales/Counts',
    ]);
  });

  it('rejects incomplete, unsupported and malformed definitions instead of silently losing dependencies', () => {
    for (const xml of [
      '<Report/>',
      '<Dashboard>',
      '<Dashboard/>',
      '<Dashboard/><Dashboard/>',
      '<Dashboard><title>X</title><dashboardType>SpecifiedUser</dashboardType></Dashboard>',
      `<Dashboard>${header}<leftSection><components><componentType>VisualforcePage</componentType><customPage>Page</customPage></components></leftSection></Dashboard>`,
      `<Dashboard>${header}<leftSection><components><componentType>Table</componentType></components></leftSection></Dashboard>`,
      `<Dashboard>${header}<dashboardGridLayout><dashboardGridComponents><rowIndex>0</rowIndex></dashboardGridComponents></dashboardGridLayout></Dashboard>`,
      `<Dashboard>${header}<leftSection><components><componentType>Table</componentType><report>A/B</report><dashboardTableColumn/></components></leftSection></Dashboard>`,
    ])
      expect(() => parseDashboard(xml), xml).to.throw();
  });
});
