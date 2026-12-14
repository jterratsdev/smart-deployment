import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { nativeCandidateReferences, requiresUnknownObservation } from '../dependencies/native-reference-candidates.js';
import { experienceDigest, readExperienceSnapshot } from '../utils/experience-bundle-snapshot.js';
import type { MetadataComponent } from '../types/metadata.js';
import type { ReferenceResolutionProvider, ReferenceResolutionReport } from '../types/reference-resolution.js';
import { getExecutionGraph, REFERENCE_EVIDENCE_TTL_MS } from '../dependencies/reference-resolution.js';
import type { DependencyAnalysisResult } from '../types/dependency.js';
import { digitalContentDigest, readDigitalContentSnapshot } from '../utils/digital-content-snapshot.js';
import { validateNativePages, type NativePageValidator, type NativePageSource } from './native-page-validation.js';

type PageCandidate = { component: MetadataComponent; references: string[] };

export function nativePageCandidates(analysis: DependencyAnalysisResult): PageCandidate[] {
  const graph = getExecutionGraph(analysis);
  const excluded = new Set(analysis.scopeExcludedLocalReferences);
  return [...analysis.components.values()].flatMap((component) => {
    if (!component.sourceDigest) return [];
    const references = nativeCandidateReferences(component).filter(
      (reference) =>
        !excluded.has(reference) &&
        !analysis.components.has(reference) &&
        graph.get(`${component.type}:${component.name}`)?.has(reference)
    );
    return references.length ? [{ component, references }] : [];
  });
}

export class NativePageReferenceProvider implements ReferenceResolutionProvider {
  private cached?: { key: string; observedAt: number; jobId: string };
  public constructor(
    private readonly pages: readonly PageCandidate[],
    private readonly base: ReferenceResolutionProvider,
    private readonly validate: NativePageValidator = validateNativePages,
    private readonly now: () => number = Date.now
  ) {}

  public async assertSourcesUnchanged(): Promise<void> {
    await this.readSources();
  }

  public async resolve(
    references: readonly string[],
    targetOrg: string,
    apiVersion: string
  ): Promise<ReferenceResolutionReport> {
    const report = await this.base.resolve(references, targetOrg, apiVersion);
    if (!report.target) return report;
    const sources = await this.readSources();
    const key = JSON.stringify(report.target);
    if (
      !this.cached ||
      this.cached.key !== key ||
      this.now() - this.cached.observedAt >= REFERENCE_EVIDENCE_TTL_MS ||
      this.now() < this.cached.observedAt
    ) {
      this.cached = undefined;
      const validation = await this.validate(sources, targetOrg, report.target);
      await this.assertSourcesUnchanged();
      if (validation.succeeded && validation.jobId)
        this.cached = { key, observedAt: this.now(), jobId: validation.jobId };
    }
    const proof = this.cached;
    const requested = new Set(references);
    const unresolved = unresolvedSymbols(report);
    return {
      ...report,
      observations: [
        ...report.observations,
        ...this.pages.flatMap(({ component, references: symbols }) =>
          symbols
            .filter(
              (symbol) =>
                requested.has(symbol) && (!requiresUnknownObservation(component.type) || unresolved.has(symbol))
            )
            .map((reference) => ({
              reference,
              consumer: { nodeId: `${component.type}:${component.name}`, sourceDigest: component.sourceDigest! },
              status: proof ? ('target-present' as const) : ('target-unknown' as const),
              reason: proof
                ? 'Native checkOnly accepted this exact configuration.'
                : 'Native configuration validation did not succeed.',
              ...(proof
                ? {
                    evidence: {
                      ...report.target!,
                      resolver: 'native-page-validation',
                      source: `MetadataAPI:checkOnly:${proof.jobId}`,
                      observedAt: new Date(proof.observedAt).toISOString(),
                      completeness: 'positive-only' as const,
                    },
                  }
                : {}),
            }))
        ),
      ],
    };
  }

  private async readSources(): Promise<NativePageSource[]> {
    return Promise.all(
      this.pages.map(async ({ component }) => {
        if (component.type === 'ExperienceBundle') {
          const snapshot = await readExperienceSnapshot(component.filePath.slice(0, -'.site-meta.xml'.length));
          if (experienceDigest(snapshot) !== component.sourceDigest)
            throw new Error('ExperienceBundle changed after analysis. Rebuild the deployment plan.');
          return {
            nodeId: 'ExperienceBundle:' + component.name,
            xml: snapshot.descriptor,
            experienceFiles: snapshot.resources,
          };
        }
        if (component.type === 'DigitalExperience') {
          const snapshot = await readDigitalContentSnapshot(component.filePath);
          if (digitalContentDigest(snapshot) !== component.sourceDigest)
            throw new Error('Digital Experience source changed after analysis. Rebuild the deployment plan.');
          return {
            nodeId: `${component.type}:${component.name}`,
            xml: snapshot.descriptor,
            digitalContent: {
              content: snapshot.content,
              workspaceXml: snapshot.workspaceXml,
              stylesheet: snapshot.stylesheet,
            },
          };
        }
        const xml = await readFile(component.filePath, 'utf8');
        if (createHash('sha256').update(xml).digest('hex') !== component.sourceDigest)
          throw new Error('Native validation source changed after analysis. Rebuild the deployment plan.');
        return { nodeId: `${component.type}:${component.name}`, xml };
      })
    );
  }
}

function unresolvedSymbols(report: ReferenceResolutionReport): Set<string> {
  const unresolved = new Set<string>();
  const seen = new Set<string>();
  for (const observation of report.observations) {
    const { reference, status } = observation;

    if (
      !seen.has(reference) &&
      status === 'target-unknown' &&
      !observation.consumer &&
      !observation.boundReferences?.length
    )
      unresolved.add(reference);
    else unresolved.delete(reference);
    seen.add(reference);
  }
  return unresolved;
}
