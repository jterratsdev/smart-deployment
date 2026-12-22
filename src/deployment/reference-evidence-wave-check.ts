import type { DependencyAnalysisResult } from '../types/dependency.js';
import type { ReferenceResolutionProvider, ReferenceResolutionReport } from '../types/reference-resolution.js';
import type { Wave } from '../waves/wave-builder.js';
import { WaveValidator } from '../waves/wave-validator.js';
import { getExecutionGraph, REFERENCE_EVIDENCE_TTL_MS } from '../dependencies/reference-resolution.js';
import { refreshReferenceEvidence } from './reference-evidence-preflight.js';

/** Revalidate after long barriers or deployment waits; never deploy using expired facts. */
export function createReferenceEvidenceWaveCheck(options: {
  analysis: DependencyAnalysisResult;
  waves: Wave[];
  targetOrg?: string;
  apiVersion: string;
  provider?: ReferenceResolutionProvider;
  now?: () => number;
}): () => Promise<ReferenceResolutionReport | undefined> {
  let analysis = options.analysis;
  return async () => {
    const report = analysis.referenceResolutions;
    if (!report?.target) return report;
    const now = options.now?.() ?? Date.now();
    const observations = report.observations.filter((item) => item.status === 'target-present');
    const fresh =
      observations.length > 0 &&
      observations.every((item) => {
        const age = now - Date.parse(item.evidence?.observedAt ?? '');
        return Number.isFinite(age) && age >= 0 && age < REFERENCE_EVIDENCE_TTL_MS;
      });
    if (!fresh) {
      analysis = await refreshReferenceEvidence(analysis, options.targetOrg, options.apiVersion, options.provider);
      const validation = new WaveValidator().validateWaves(options.waves, getExecutionGraph(analysis), analysis.edges);
      if (!validation.isValid)
        throw new Error(['Dependency evidence changed before deployment.', ...validation.errors].join('\n'));
    }
    return analysis.referenceResolutions;
  };
}
