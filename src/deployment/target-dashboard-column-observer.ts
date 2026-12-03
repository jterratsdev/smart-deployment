import type { ReferenceEvidence, ReferenceResolution } from '../types/reference-resolution.js';

export type TargetSavedReport = {
  fullName: string;
  id: string;
  reportMetadata?: { id?: string; developerName?: string; reportType?: { type?: string } };
};
export type TargetSavedReportLookup = (fullName: string) => Promise<TargetSavedReport | undefined>;
type ColumnObserver = (reference: string, evidence: ReferenceEvidence) => Promise<ReferenceResolution>;

export function createTargetDashboardColumnObserver(
  lookup: TargetSavedReportLookup | undefined,
  observeColumn: ColumnObserver
): ColumnObserver {
  const cache = new Map<string, Promise<TargetSavedReport | undefined>>();
  return async (reference, evidence) => {
    const unknown: ReferenceResolution = {
      reference,
      evidence,
      status: 'target-unknown',
      reason: 'Dashboard report identity and column schema were not verified.',
    };
    const match = /^DashboardReportColumn:([^:]+):([^:]+)$/.exec(reference);
    if (!match || !lookup) return unknown;
    let report: string;
    let column: string;
    try {
      report = decodeURIComponent(match[1]);
      column = decodeURIComponent(match[2]);
    } catch {
      return unknown;
    }
    if (!/^[\w$]+(?:\/[\w$]+)+$/.test(report) || !column.trim()) return unknown;
    let request = cache.get(report);
    if (!request) {
      request = lookup(report).catch(() => undefined);
      cache.set(report, request);
    }
    const saved = await request;
    const metadata = saved?.reportMetadata;
    if (
      !saved ||
      saved.fullName !== report ||
      !/^00O[A-Za-z0-9]{12}(?:[A-Za-z0-9]{3})?$/.test(saved.id) ||
      metadata?.id !== saved.id ||
      metadata.developerName !== report.slice(report.lastIndexOf('/') + 1) ||
      !metadata.reportType?.type
    )
      return unknown;
    const result = await observeColumn(
      `ReportColumn:${encodeURIComponent(metadata.reportType.type)}:${encodeURIComponent(column)}`,
      evidence
    );
    return { ...result, reference };
  };
}
