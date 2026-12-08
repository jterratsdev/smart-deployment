import type { DependencyGraph, NodeId } from './dependency.js';

/** Structured source facts; execution policy must also verify provenance and constraints. */
export type MetadataDependencyRelation = 'view-override' | 'page-component' | 'aura-controller' | 'schema-reference';

export type ExecutionConstraint =
  | 'must-exist-before'
  | 'same-transaction-allowed'
  | 'compile-order'
  | 'activation-after'
  | 'runtime-only'
  | 'unknown';
export type ReferenceEvidence = {
  resolver: string;
  source: string;
  observedAt: string;
  apiVersion: string;
  orgId?: string;
  principal?: string;
  completeness: 'positive-only' | 'authoritative';
};
export type ReferenceResolution = {
  reference: NodeId;
  /** Evidence applies only to this exact consumer source, never to the symbol globally. */
  consumer?: { nodeId: NodeId; sourceDigest: string };
  status: 'platform-contract' | 'target-present' | 'target-missing' | 'target-unknown' | 'ambiguous';
  reason: string;
  evidence?: ReferenceEvidence;
  readiness?: 'active' | 'inactive' | 'unknown';
  /** Concrete schema definitions observed behind an alias; local definitions remain deployment prerequisites. */
  boundReferences?: NodeId[];
};
export type ReferenceResolutionReport = {
  target?: ReferenceTargetContext;
  observations: ReferenceResolution[];
};
export type ReferenceTargetContext = { orgId: string; principal: string; apiVersion: string };
export type ReferenceResolutionProvider = {
  resolve(references: readonly NodeId[], targetOrg: string, apiVersion: string): Promise<ReferenceResolutionReport>;
};
export type ExecutionProjection = { graph: DependencyGraph; resolutions: ReferenceResolutionReport };
