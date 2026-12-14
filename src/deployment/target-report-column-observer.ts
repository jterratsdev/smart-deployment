import type { ReferenceEvidence, ReferenceResolution } from '../types/reference-resolution.js';
import type { TargetDescribe } from './target-object-schema.js';
import { bindReportTable, type ReportPathBinding } from './target-report-relationship.js';
import type { TargetReportDescribe } from './target-report-projection.js';
import { createTargetReportTableBinder } from './target-report-table-binder.js';
import { bindReportFieldPath, getReportNameAliasFields } from './target-report-field-path.js';
import { createTargetReportRootColumnObserver } from './target-report-root-column.js';
import { createTargetReportJoinedColumnObserver } from './target-report-joined-column.js';

/** Custom paths and lookup traversals remain unresolved until their local bindings are supported. */
export function createTargetReportColumnObserver(
  describe: TargetDescribe,
  reportDescribe?: TargetReportDescribe
): (reference: string, evidence: ReferenceEvidence) => Promise<ReferenceResolution> {
  const bindTable = createTargetReportTableBinder(describe, reportDescribe);
  const observeRootColumn = createTargetReportRootColumnObserver(reportDescribe, describe);
  const observeJoinedColumn = createTargetReportJoinedColumnObserver(describe, reportDescribe);
  return async (reference, evidence) => {
    const unknown = (): ReferenceResolution => ({
      reference,
      status: 'target-unknown',
      evidence,
      reason: 'Report reference was not bound uniquely; schema visibility does not prove absence.',
    });
    const column =
      /^ReportTypeColumn:[A-Za-z][\w]*:([A-Za-z][\w]*(?:\.[A-Za-z][\w]*)*):([A-Za-z][\w]*(?:\.[A-Za-z][\w]*)?)$/.exec(
        reference
      );
    const relationship = /^ReportTypeRelationship:(?:([A-Za-z][\w]*):)?([A-Za-z][\w]*(?:\.[A-Za-z][\w]*)+)$/.exec(
      reference
    );
    const table = column?.[1] ?? relationship?.[2];
    if (!table) return unknown();
    const reportName = column ? reference.split(':')[1] : relationship?.[1];
    const { binding, usesReportMetadata } = await bindReferenceTable(
      { table, reportName, isColumn: column !== null },
      describe,
      bindTable
    );
    if (binding.status !== 'target-present') return { ...unknown(), status: binding.status };
    const boundReferences = [...binding.boundReferences];
    if (column) {
      const exact = binding.schema.fields.filter(
        (field) => field.name === column[2] || field.relationshipName === column[2]
      );
      const matches = exact.length === 0 && column[2] === 'Name' ? getReportNameAliasFields(binding.schema) : exact;
      if (matches.length > 1)
        return { ...unknown(), status: 'ambiguous', reason: 'Report column matches multiple schema fields.' };
      if (matches.length !== 1) {
        const observe = table.includes('.') ? observeJoinedColumn : observeRootColumn;
        return observe({ reference, reportName: reportName!, table, field: column[2], binding, evidence });
      }
      const field = matches[0];
      if (field.name.includes('__') && field.name !== column[2] && !(column[2] === 'Name' && field.nameField))
        return unknown();
      const fieldPath = `${binding.schema.name}.${field.name}`;
      const fieldBinding = await bindReportFieldPath(fieldPath, fieldPath, describe);
      if (fieldBinding.status !== 'target-present') return { ...unknown(), status: fieldBinding.status };
      boundReferences.push(...fieldBinding.boundReferences);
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
          ...binding.owners
            .filter((owner) => owner !== 'Activity' || !binding.activitySources)
            .map((owner) => `/services/data/v${evidence.apiVersion}/sobjects/${owner}/describe`),
          ...(usesReportMetadata && reportName
            ? [`/services/data/v${evidence.apiVersion}/analytics/reportTypes/${reportName}__c`]
            : []),
        ].join('; '),
      },
    };
  };
}

async function bindReferenceTable(
  reference: { table: string; reportName?: string; isColumn: boolean },
  describe: TargetDescribe,
  bindTable: ReturnType<typeof createTargetReportTableBinder>
): Promise<{ binding: ReportPathBinding; usesReportMetadata: boolean }> {
  if (!reference.isColumn) {
    const direct = await bindReportTable(reference.table, describe);
    if (direct.status !== 'target-unknown') return { binding: direct, usesReportMetadata: false };
  }
  if (!reference.reportName) return { binding: { status: 'target-unknown' }, usesReportMetadata: false };
  return {
    binding: await bindTable(reference.reportName, reference.table),
    usesReportMetadata: reference.table.includes('.'),
  };
}
