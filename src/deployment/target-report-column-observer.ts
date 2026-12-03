import type { ReferenceEvidence, ReferenceResolution } from '../types/reference-resolution.js';
import type { TargetDescribe } from './target-object-schema.js';
import { bindReportTable } from './target-report-relationship.js';
import { createTargetReportProjection, type TargetReportDescribe } from './target-report-projection.js';

/** Custom paths and lookup traversals remain unresolved until their local bindings are supported. */
export function createTargetReportColumnObserver(
  describe: TargetDescribe,
  reportDescribe?: TargetReportDescribe
): (reference: string, evidence: ReferenceEvidence) => Promise<ReferenceResolution> {
  const project = createTargetReportProjection(describe, reportDescribe);
  return async (reference, evidence) => {
    const unknown = (): ReferenceResolution => ({
      reference,
      status: 'target-unknown',
      evidence,
      reason: 'Report reference was not bound uniquely; schema visibility does not prove absence.',
    });
    const column = /^ReportTypeColumn:[A-Za-z][\w]*:([A-Za-z][\w]*(?:\.[A-Za-z][\w]*)*):([A-Za-z][\w]*)$/.exec(
      reference
    );
    const relationship = /^ReportTypeRelationship:([A-Za-z][\w]*(?:\.[A-Za-z][\w]*)+)$/.exec(reference);
    const table = column?.[1] ?? relationship?.[1];
    if (!table) return unknown();
    const path = await bindReportTable(table, describe);
    const reportName = reference.split(':')[1];
    const binding = column ? await project(reportName, path) : path;
    if (binding.status !== 'target-present') return { ...unknown(), status: binding.status };
    const boundReferences = [...binding.boundReferences];
    if (column) {
      const matches = binding.schema.fields.filter(
        (field) => field.name === column[2] || field.relationshipName === column[2]
      );
      if (matches.length > 1)
        return { ...unknown(), status: 'ambiguous', reason: 'Report column matches multiple schema fields.' };
      if (matches.length !== 1) return unknown();
      const field = matches[0];
      const isExactCustomField = field.name === column[2] && field.name.endsWith('__c');
      if (field.name.includes('__') && !isExactCustomField) return unknown();
      boundReferences.push(`CustomField:${binding.schema.name}.${matches[0].name}`);
    }
    return {
      reference,
      status: 'target-present',
      boundReferences: [...new Set(boundReferences)],
      reason:
        'Report reference binds to an observed standard schema path; local definitions remain deployment prerequisites.',
      evidence: {
        ...evidence,
        source: [
          ...binding.owners.map((owner) => `/services/data/v${evidence.apiVersion}/sobjects/${owner}/describe`),
          ...(column && table.includes('.')
            ? [`/services/data/v${evidence.apiVersion}/analytics/reportTypes/${reportName}__c`]
            : []),
        ].join('; '),
      },
    };
  };
}
