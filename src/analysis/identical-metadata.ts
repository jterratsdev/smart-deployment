import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { DependencyGraphBuilder } from '../dependencies/dependency-graph-builder.js';
import {
  fileDigest,
  retrieveXmlSnapshot,
  type XmlMember,
  type TargetXmlSnapshot,
} from '../deployment/target-xml-snapshot.js';
import type { ScanResult } from '../services/metadata-scanner-service.js';
import type { MetadataComponent } from '../types/metadata.js';
import type { ReferenceTargetContext } from '../types/reference-resolution.js';

export type IdenticalMetadataProof = {
  target: ReferenceTargetContext;
  retrieveId: string;
  skipped: Array<{ nodeId: string; sha256: string }>;
};
type Candidate = XmlMember & { filePath: string; nodeId: string };
type Snapshot = (members: readonly XmlMember[], org: string, api: string) => Promise<TargetXmlSnapshot>;

async function candidate(component: MetadataComponent): Promise<Candidate | undefined> {
  const { name, type, filePath } = component;
  const directory = path.dirname(filePath);
  const filename = path.basename(filePath);
  if (
    !/^[A-Za-z]\w*(?:\.[A-Za-z]\w*)*$/.test(name) ||
    !filename.startsWith(name + '.') ||
    !/^\.[A-Za-z]\w*-meta\.xml$/.test(filename.slice(name.length)) ||
    path.basename(path.dirname(directory)) !== 'default' ||
    path.basename(path.dirname(path.dirname(directory))) !== 'main'
  )
    return undefined;
  const siblings = await readdir(directory);
  if (siblings.some((other) => other !== filename && (other === name || other.startsWith(name + '.'))))
    return undefined;
  return {
    name,
    type,
    filePath,
    nodeId: type + ':' + name,
    relativePath: path.join('main', 'default', path.basename(directory), filename),
  };
}

export async function compareIdenticalMetadata(
  scan: ScanResult,
  types: readonly string[],
  org: string | undefined,
  retrieve: Snapshot = retrieveXmlSnapshot
): Promise<IdenticalMetadataProof | undefined> {
  if (
    !org ||
    !types.length ||
    types.some((type) => !/^[A-Za-z]\w*$/.test(type) || !scan.components.some((c) => c.type === type))
  )
    throw new Error('--skip-identical requires a target org and metadata types present in the scan.');
  const result = scan.dependencyResult;
  const incoming = new Set(
    [...result.graph.values(), ...(result.executionGraph?.values() ?? [])].flatMap((refs) => [...refs])
  );
  const selected = scan.components.filter((c) => types.includes(c.type) && !incoming.has(c.type + ':' + c.name));
  const candidates = (await Promise.all(selected.map(candidate))).filter((c): c is Candidate => !!c);
  if (!candidates.length) return undefined;
  const snapshot = await retrieve(candidates, org, scan.apiVersion);
  const skipped = (
    await Promise.all(
      candidates.map(async (item) => {
        const sha256 = snapshot.digests.get(item.nodeId);
        if (
          sha256 &&
          candidates.filter((c) => c.nodeId === item.nodeId).length === 1 &&
          sha256 === (await fileDigest(scan.projectRoot, item.filePath))
        )
          return { nodeId: item.nodeId, sha256 };
        return undefined;
      })
    )
  ).filter((item): item is { nodeId: string; sha256: string } => !!item);
  return {
    target: snapshot.target,
    retrieveId: snapshot.retrieveId,
    skipped: skipped.sort((a, b) => a.nodeId.localeCompare(b.nodeId)),
  };
}

export function omitVerifiedMetadata(scan: ScanResult, proof: IdenticalMetadataProof): ScanResult {
  const skipped = new Set(proof.skipped.map((item) => item.nodeId));
  const components = scan.components.filter((c) => !skipped.has(c.type + ':' + c.name));
  const builder = new DependencyGraphBuilder();
  builder.addComponents(components);
  const dependencyResult = builder.build();
  const previous = scan.dependencyResult;
  // The retrieve binds the plan even when every remaining dependency is local.
  dependencyResult.referenceResolutions = {
    target: proof.target,
    observations: previous.referenceResolutions?.observations ?? [],
  };
  dependencyResult.executionGraph = new Map(
    [...(previous.executionGraph ?? previous.graph)].filter(([id]) => !skipped.has(id))
  );
  return { ...scan, components, dependencyResult };
}
