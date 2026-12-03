import type { ReferenceEvidence, ReferenceResolution } from '../types/reference-resolution.js';

export type TargetReportSchemaDescription = {
  attributes?: { reportType?: string };
  reportMetadata?: { reportType?: { type?: string } };
  reportTypeMetadata?: { categories?: Array<{ columns: Record<string, { entityColumnName?: string }> }> };
};
export type TargetReportSchemaDescribe = (name: string) => Promise<TargetReportSchemaDescription>;

export function createTargetReportSchemaObserver(
  describe?: TargetReportSchemaDescribe
): (reference: string, evidence: ReferenceEvidence) => Promise<ReferenceResolution> {
  const cache = new Map<string, Promise<TargetReportSchemaDescription | undefined>>();
  return async (reference, evidence) => {
    const unknown: ReferenceResolution = {
      reference,
      status: 'target-unknown',
      evidence,
      reason: 'Report schema identity was not verified; unavailable metadata does not prove absence.',
    };
    const name = /^ReportSchema:([A-Za-z][\w]*)$/.exec(reference)?.[1];
    if (!name || !describe) return unknown;
    let request = cache.get(name);
    if (!request) {
      request = describe(name).catch(() => undefined);
      cache.set(name, request);
    }
    const schema = await request;
    if (
      schema?.attributes?.reportType !== name ||
      schema.reportMetadata?.reportType?.type !== name ||
      !Array.isArray(schema.reportTypeMetadata?.categories)
    )
      return unknown;
    return {
      reference,
      status: 'target-present',
      reason: 'Exact Analytics report schema observed; local ReportType and column prerequisites remain separate.',
      evidence: { ...evidence, source: `/services/data/v${evidence.apiVersion}/analytics/reportTypes/${name}` },
    };
  };
}
