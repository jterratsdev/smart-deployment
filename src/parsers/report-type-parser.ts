import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { normalizeArray } from './parser-utils.js';

type ReportJoin = { relationship?: string; join?: ReportJoin };
type ReportColumn = { table?: string; field?: string };
type ReportDefinition = {
  baseObject?: string;
  join?: ReportJoin;
  sections?: { columns?: ReportColumn | ReportColumn[] } | Array<{ columns?: ReportColumn | ReportColumn[] }>;
};

/** Relationship paths require schema binding; never treat them as object API names. */
export function parseReportTypeDependencies(name: string, xml: string): Set<string> {
  if (XMLValidator.validate(xml) !== true) throw new Error('Invalid ReportType XML');
  const { ReportType: definition } = new XMLParser({ parseTagValue: false }).parse(xml) as {
    ReportType?: ReportDefinition;
  };
  const owner = definition?.baseObject;
  if (!owner?.trim()) throw new Error('ReportType requires a baseObject');
  const dependencies = new Set<string>([`CustomObject:${owner}`]);
  let join = definition?.join;
  let joinPath = owner;
  while (join) {
    if (!join.relationship?.trim()) throw new Error('ReportType join requires a relationship');
    joinPath += `.${join.relationship}`;
    dependencies.add(`ReportTypeRelationship:${name}:${joinPath}`);
    join = join.join;
  }
  for (const section of normalizeArray(definition?.sections)) {
    for (const column of normalizeArray(section.columns)) {
      if (!column.table?.trim() || !column.field?.trim()) throw new Error('ReportType column requires table and field');
      dependencies.add(
        column.table === owner && /^[A-Za-z][A-Za-z0-9_]*__c$/.test(column.field)
          ? `CustomField:${owner}.${column.field}`
          : `ReportTypeColumn:${name}:${column.table}:${column.field}`
      );
    }
  }
  return dependencies;
}
