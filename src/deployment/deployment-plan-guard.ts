import { CycleRemediationPlanner, type CycleRemediationPlan } from '../dependencies/cycle-remediation-planner.js';
import type { DependencyEdge, DependencyGraph, NodeId } from '../types/dependency.js';
import type { MetadataComponent } from '../types/metadata.js';
import { buildDeploymentUnits } from '../waves/deployment-units.js';
import { WaveValidator } from '../waves/wave-validator.js';
import type { Wave } from '../waves/wave-builder.js';
import type { ReferenceResolutionReport } from '../types/reference-resolution.js';
import { buildDataQualityRuleGuardError, findDataQualityRuleComponentKeys } from './data-quality-rule-guard.js';

export function assertRemediationEvidenceScope(
  plan: CycleRemediationPlan | undefined,
  report: ReferenceResolutionReport | undefined
): void {
  if (plan?.cycles.length && report?.observations.some((item) => item.status === 'target-present')) {
    throw new Error(
      'Legacy source-edit cycle remediation cannot use target-resolved prerequisites. Use a proven compilation unit or resolve the cycle explicitly.'
    );
  }
}

export function assertExecutableWaves(
  waves: Wave[],
  graph: DependencyGraph,
  remediationPlan?: CycleRemediationPlan,
  edges: readonly DependencyEdge[] = []
): void {
  if (remediationPlan?.cycles.length) return;
  const validation = new WaveValidator().validateWaves(waves, graph, edges);
  if (!validation.isValid) throw new Error(['Deployment plan is invalid:', ...validation.errors].join('\n'));
}

export function prepareExecutionRemediation(options: {
  graph: DependencyGraph;
  edges?: readonly DependencyEdge[];
  components: ReadonlyMap<NodeId, MetadataComponent>;
  waves: Wave[];
  destructive: boolean;
  allowCycleRemediation: boolean;
  log: (message: string) => void;
}): CycleRemediationPlan | undefined {
  const blocked = findDataQualityRuleComponentKeys([...options.components.values()]);
  if (blocked.length) throw new Error(buildDataQualityRuleGuardError(blocked));
  for (const [component, dependencies] of options.graph) {
    for (const dependency of dependencies) {
      if (!options.graph.has(dependency))
        throw new Error(`Unresolved dependency ${dependency} required by ${component}`);
    }
  }
  const units = buildDeploymentUnits(options.graph, options.edges);
  if (options.destructive && [...units.members.values()].some((members) => members.length > 1)) {
    throw new Error('Deleting co-deployment units requires a separate deactivation plan.');
  }
  const plan = options.destructive
    ? undefined
    : new CycleRemediationPlanner(units.graph, { components: options.components }).createPlan();
  if (plan && plan.cycles.length > 0) {
    options.log(`♻️ Detected ${plan.cycles.length} circular dependency cycle(s).`);
    assertRemediationSupported(plan, options.allowCycleRemediation, options.graph);
  } else {
    assertExecutableWaves(options.waves, options.graph, undefined, options.edges);
  }
  return plan;
}

function assertRemediationSupported(plan: CycleRemediationPlan, allowed: boolean, graph: DependencyGraph): void {
  if (!allowed) {
    throw new Error(
      'Circular dependencies detected. Re-run with --allow-cycle-remediation for supported ApexClass cycles or resolve them manually.'
    );
  }
  if (!plan.supported) {
    throw new Error(
      ['Cycle remediation was requested, but one or more cycles are not safely supported.', ...plan.warnings].join('\n')
    );
  }
  const cycleNodes = new Set(plan.cycles.flatMap((cycle) => cycle.nodes));
  const nonCycleNodes = [...graph.keys()].filter((nodeId) => !cycleNodes.has(nodeId));
  if (nonCycleNodes.length > 0) {
    throw new Error(
      `Cycle remediation cannot safely compose with non-cycle components: ${nonCycleNodes.sort().join(', ')}`
    );
  }
}
