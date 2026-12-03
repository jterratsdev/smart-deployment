import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { extractSingleXmlRoot, normalizeArray } from './parser-utils.js';

type OneOrMany<T> = T | T[];
type Component = {
  componentType?: string;
  report?: string;
  groupingColumn?: string;
  secondaryGroupingColumn?: string;
  chartSummary?: OneOrMany<{ column?: string }>;
  dashboardTableColumn?: OneOrMany<{ column?: string }>;
  dashboardFilterColumns?: OneOrMany<{ column?: string }>;
  flexComponentProperties?: { flexTableColumn?: OneOrMany<{ reportColumn?: string }> };
  drillDownUrl?: string;
};
type DashboardDefinition = {
  title?: string;
  owner?: string;
  runningUser?: string;
  dashboardType?: string;
  leftSection?: { components?: OneOrMany<Component> };
  middleSection?: { components?: OneOrMany<Component> };
  rightSection?: { components?: OneOrMany<Component> };
  dashboardGridLayout?: { dashboardGridComponents?: OneOrMany<{ dashboardComponent?: Component }> };
};

export type DashboardFacts = {
  owner?: string;
  runningUser?: string;
  dashboardType: string;
  components: Array<{ type: string; report: string; columns: string[]; drillDownUrl?: string }>;
};

const REPORT_COMPONENT_TYPES = new Set([
  'Metric',
  'Donut',
  'Bar',
  'Column',
  'FlexTable',
  'Gauge',
  'Table',
  'ColumnStacked',
  'Funnel',
  'LineGrouped',
  'Pie',
  'BarStacked',
  'ColumnGrouped',
  'BarGrouped',
  'BarStacked100',
  'LineGroupedCumulative',
]);

export function parseDashboard(xml: string): DashboardFacts {
  if (XMLValidator.validate(xml) !== true) throw new Error('Invalid Dashboard XML');
  const definition = extractSingleXmlRoot<DashboardDefinition>(
    new XMLParser({ parseTagValue: false }).parse(xml) as Record<string, unknown>,
    'Dashboard'
  );
  requiredString(definition.title, 'title');
  const dashboardType = requiredString(definition.dashboardType, 'dashboardType');
  if (!['SpecifiedUser', 'LoggedInUser', 'MyTeamUser'].includes(dashboardType))
    throw new Error('Unsupported Dashboard execution type');
  if (dashboardType === 'SpecifiedUser') requiredString(definition.runningUser, 'runningUser');
  const components = [
    ...normalizeArray(definition.leftSection?.components),
    ...normalizeArray(definition.middleSection?.components),
    ...normalizeArray(definition.rightSection?.components),
    ...normalizeArray(definition.dashboardGridLayout?.dashboardGridComponents).map((item) => {
      if (!item.dashboardComponent) throw new Error('Dashboard grid entry requires a component');
      return item.dashboardComponent;
    }),
  ];
  return {
    owner: optionalString(definition.owner, 'owner'),
    runningUser: optionalString(definition.runningUser, 'runningUser'),
    dashboardType,
    components: components.map(parseComponent),
  };
}

function parseComponent(component: Component): DashboardFacts['components'][number] {
  const type = requiredString(component.componentType, 'componentType');
  if (!REPORT_COMPONENT_TYPES.has(type)) throw new Error(`Unsupported Dashboard component type: ${type}`);
  const columns = [
    ...normalizeArray(component.chartSummary).map((item) => requiredString(item.column, 'chartSummary.column')),
    ...normalizeArray(component.dashboardTableColumn).map((item) =>
      requiredString(item.column, 'dashboardTableColumn.column')
    ),
    ...normalizeArray(component.dashboardFilterColumns).map((item) =>
      requiredString(item.column, 'dashboardFilterColumns.column')
    ),
    ...normalizeArray(component.flexComponentProperties?.flexTableColumn).map((item) =>
      requiredString(item.reportColumn, 'flexTableColumn.reportColumn')
    ),
    ...[component.groupingColumn, component.secondaryGroupingColumn]
      .filter((value) => value !== undefined)
      .map((value) => requiredString(value, 'groupingColumn')),
  ];
  return {
    type,
    report: requiredString(component.report, 'report'),
    columns: [...new Set(columns)].filter((column) => column !== 'RowCount'),
    drillDownUrl: optionalString(component.drillDownUrl, 'drillDownUrl'),
  };
}

function requiredString(value: string | undefined, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`Dashboard requires ${field}`);
  return value;
}

function optionalString(value: string | undefined, field: string): string | undefined {
  return value === undefined ? undefined : requiredString(value, field);
}
