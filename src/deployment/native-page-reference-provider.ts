import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { supportsExperienceReference } from '../dependencies/reference-policies.js';
import { experienceDigest, readExperienceSnapshot } from '../utils/experience-bundle-snapshot.js';
import type { MetadataComponent } from '../types/metadata.js';
import type { ReferenceResolutionProvider, ReferenceResolutionReport } from '../types/reference-resolution.js';
import { getExecutionGraph, REFERENCE_EVIDENCE_TTL_MS } from '../dependencies/reference-resolution.js';
import type { DependencyAnalysisResult } from '../types/dependency.js';
import { nativeReportName, supportsNativeReportReference } from '../dependencies/native-report-reference.js';
import { digitalContentDigest, readDigitalContentSnapshot } from '../utils/digital-content-snapshot.js';
import { validateNativePages, type NativePageValidator, type NativePageSource } from './native-page-validation.js';

type PageCandidate = { component: MetadataComponent; references: string[] };

function candidateReferences(component: MetadataComponent): string[] {
  if (component.type === 'Report') return reportReferences(component);
  if (component.type === 'ExperienceBundle' && [...component.dependencies].some((dep) => dep.startsWith('Network:'))) {
    return [...component.dependencies].filter((ref) => supportsExperienceReference(component.name, ref));
  }
  if (
    component.type === 'DigitalExperience' &&
    component.facts?.kind === 'digital-content' &&
    component.facts.isNativeValidationSupported
  ) {
    const guard = `DigitalExperienceContentConfiguration:${encodeURIComponent(component.name)}`;
    return [...component.dependencies].filter(
      (reference) => reference === guard || reference.startsWith('ExperienceComponent:')
    );
  }
  if (
    component.type === 'DigitalExperienceBundle' &&
    /^site\/[A-Za-z]\w*$/.test(component.name) &&
    component.facts?.kind === 'digital-workspace' &&
    component.facts.isNativeValidationSupported
  ) {
    const reference = `DigitalExperienceWorkspaceConfiguration:${encodeURIComponent(component.name)}`;
    return component.dependencies.has(reference) ? [reference] : [];
  }
  if (component.type === 'Layout' && component.facts?.kind === 'layout') {
    const owner = component.name.split('-')[0];
    if (owner === 'Case')
      return ['QuickAction:Case.CaseComment', 'QuickAction:Case.ChangeStatus'].filter((reference) =>
        component.dependencies.has(reference)
      );
    const fields =
      owner === 'User' ? ['ProfilePhotoId', 'BannerPhotoId'] : ['IsProtected', 'CreatedById', 'LastModifiedById'];
    if (owner !== 'User' && !/^[A-Za-z]\w*__mdt$/.test(owner)) return [];
    return fields
      .map((field) => `CustomField:${owner}.${field}`)
      .filter((reference) => component.dependencies.has(reference));
  }
  if (component.type !== 'FlexiPage') return [];
  return (component.dependencyDetails ?? [])
    .filter(
      (detail) =>
        detail.source === 'parser' &&
        detail.relation === 'page-component' &&
        detail.kind === 'hard' &&
        /^[a-z][\w]*:[A-Za-z][\w]*$/.test(detail.nodeId)
    )
    .map((detail) => detail.nodeId);
}

export function nativePageCandidates(analysis: DependencyAnalysisResult): PageCandidate[] {
  const graph = getExecutionGraph(analysis);
  return [...analysis.components.values()].flatMap((component) => {
    if (!component.sourceDigest) return [];
    const references = candidateReferences(component).filter(
      (reference) =>
        !analysis.components.has(reference) && graph.get(`${component.type}:${component.name}`)?.has(reference)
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
    const unresolved = unresolvedReportSymbols(report);
    return {
      ...report,
      observations: [
        ...report.observations,
        ...this.pages.flatMap(({ component, references: symbols }) =>
          symbols
            .filter((symbol) => requested.has(symbol) && (component.type !== 'Report' || unresolved.has(symbol)))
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

function reportReferences(component: MetadataComponent): string[] {
  if (component.facts?.kind !== 'report' || !nativeReportName('Report:' + component.name)) return [];
  return [...component.dependencies].filter(supportsNativeReportReference);
}

function unresolvedReportSymbols(report: ReferenceResolutionReport): Set<string> {
  const unresolved = new Set<string>();
  const seen = new Set<string>();
  for (const observation of report.observations) {
    const { reference, status } = observation;
    if (!supportsNativeReportReference(reference)) continue;
    if (!seen.has(reference) && status === 'target-unknown' && !observation.boundReferences?.length)
      unresolved.add(reference);
    else unresolved.delete(reference);
    seen.add(reference);
  }
  return unresolved;
}
