import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { extractSingleXmlRoot, normalizeArray } from './parser-utils.js';

type OneOrMany<T> = T | T[];
type Column = { field?: string };
type Formula = { isActive?: string; developerName?: string; calculatedFormula?: string; formula?: string };
type ReportDefinition = {
  reportType?: string;
  columns?: OneOrMany<Column>;
  groupingsDown?: OneOrMany<Column>;
  groupingsAcross?: OneOrMany<Column>;
  sortColumn?: string;
  timeFrameFilter?: { dateColumn?: string };
  filter?: { criteriaItems?: OneOrMany<{ column?: string; columnToColumn?: string; value?: string }> };
  chart?: {
    groupingColumn?: string;
    secondaryGroupingColumn?: string;
    chartSummaries?: OneOrMany<{ column?: string }>;
  };
  buckets?: OneOrMany<{ developerName?: string; sourceColumnName?: string }>;
  aggregates?: OneOrMany<Formula>;
  customDetailFormulas?: OneOrMany<Formula>;
  blocks?: OneOrMany<ReportDefinition>;
};

export type ReportFacts = {
  reportTypes: string[];
  dashboardColumns: string[];
  columns: Array<{ reportType: string; field: string }>;
  formulas: Array<{ reportType: string; name: string; expression: string; kind: 'summary' | 'detail' }>;
};

/** Preserve report column tokens: their names are not necessarily sObject field identities. */
export function parseReport(xml: string): ReportFacts {
  if (XMLValidator.validate(xml) !== true) throw new Error('Invalid Report XML');
  const definition = extractSingleXmlRoot<ReportDefinition>(
    new XMLParser({ parseTagValue: false }).parse(xml) as Record<string, unknown>,
    'Report'
  );
  const facts: ReportFacts = { reportTypes: [], columns: [], formulas: [], dashboardColumns: [] };
  collectReport(definition, facts);
  if (!normalizeArray(definition.blocks).length) facts.dashboardColumns = dashboardColumns(definition);
  facts.reportTypes = [...new Set(facts.reportTypes)];
  return facts;
}

function collectReport(definition: ReportDefinition, facts: ReportFacts): void {
  const blocks = normalizeArray(definition.blocks);
  if (blocks.length > 0) {
    for (const block of blocks) collectReport(block, facts);
  }
  const reportType = definition.reportType;
  if (typeof reportType !== 'string' || !reportType.trim()) {
    if (blocks.length > 0) throw new Error('Joined Report requires explicit parent reportType context');
    throw new Error('Report requires a reportType');
  }
  facts.reportTypes.push(reportType);
  const formulas = [
    ...normalizeArray(definition.aggregates).map((formula) => ({ ...formula, kind: 'summary' as const })),
    ...normalizeArray(definition.customDetailFormulas).map((formula) => ({ ...formula, kind: 'detail' as const })),
  ];
  for (const formula of formulas) {
    const expression = formula.calculatedFormula ?? formula.formula;
    if (!formula.developerName || !expression) throw new Error('Report formula requires developerName and expression');
    facts.formulas.push({ reportType, name: formula.developerName, expression, kind: formula.kind });
  }
  const localColumns = new Set([
    'RowCount',
    ...formulas.map((formula) => formula.developerName),
    ...normalizeArray(definition.buckets).map((bucket) => bucket.developerName),
  ]);
  const fields = collectColumns(definition);
  for (const field of new Set(fields)) {
    if (typeof field !== 'string' || !field.trim()) throw new Error('Report column requires a field identity');
    if (!localColumns.has(field)) facts.columns.push({ reportType, field });
  }
}

function collectColumns(definition: ReportDefinition): Array<string | undefined> {
  const chart = definition.chart;
  const optional = [
    definition.sortColumn,
    definition.timeFrameFilter?.dateColumn,
    chart?.groupingColumn,
    chart?.secondaryGroupingColumn,
  ];
  const filters = normalizeArray(definition.filter?.criteriaItems);
  return [
    ...normalizeArray(definition.columns).map((column) => column.field),
    ...normalizeArray(definition.groupingsDown).map((column) => column.field),
    ...normalizeArray(definition.groupingsAcross).map((column) => column.field),
    ...filters.flatMap((filter) =>
      filter.columnToColumn === 'true' ? [filter.column, filter.value] : [filter.column]
    ),
    ...normalizeArray(chart?.chartSummaries).map((summary) => summary.column),
    ...normalizeArray(definition.buckets).map((bucket) => bucket.sourceColumnName),
    ...optional.filter((field) => field !== undefined),
  ];
}

function dashboardColumns(definition: ReportDefinition): string[] {
  const aggregates = normalizeArray(definition.aggregates);
  const buckets = normalizeArray(definition.buckets);
  const names = [...aggregates, ...buckets, ...normalizeArray(definition.customDetailFormulas)].map(
    (c) => c.developerName
  );
  return [
    ...aggregates.filter((f) => f.isActive === 'true'),
    ...buckets.filter((b) => b.sourceColumnName?.trim() && !names.includes(b.sourceColumnName.trim())),
  ]
    .map((c) => c.developerName)
    .filter((name): name is string =>
      Boolean(name && /^[A-Za-z]\w*$/.test(name) && names.filter((n) => n === name).length === 1)
    );
}
