/**
 * Wave Builder
 * Generates deployment waves using topological sort
 *
 * @ac US-038-AC-1: Generate waves from dependency graph
 * @ac US-038-AC-2: Each wave contains independent components
 * @ac US-038-AC-3: Components in wave N don't depend on wave N+1
 * @ac US-038-AC-4: Handle components with no dependencies (wave 1)
 * @ac US-038-AC-5: Handle isolated components
 * @ac US-038-AC-6: Generate wave metadata
 *
 * @issue #38
 */

import { getLogger } from '../utils/logger.js';
import { CycleRemediationPlanner } from '../dependencies/cycle-remediation-planner.js';
import type { NodeId, DependencyEdge, DependencyGraph, CircularDependency } from '../types/dependency.js';
import type { MetadataType } from '../types/metadata.js';
import type { ResolvedWaveAction } from '../types/wave-action.js';
import { assembleWaveMetadata, calculateWaveStats } from './wave-metadata.js';
import { buildDeploymentUnits, type DeploymentUnits } from './deployment-units.js';
import { buildEdgeTypesByFrom, compareWavePriority, getNodeDeploymentStage } from './wave-priority-policy.js';
import {
  calculateInDegree,
  collectRemainingNodes,
  planTopologyStage,
  updateInDegreeForPlacedCandidates,
  type WavePlacementPolicy,
} from './wave-topology.js';

const logger = getLogger('WaveBuilder');

function collectExecutionCycleDiagnostics(units: DeploymentUnits): CircularDependency[] {
  return new CycleRemediationPlanner(units.graph)
    .createPlan()
    .cycles.filter(({ nodes }) => nodes.every((node) => units.graph.has(node)))
    .map(({ nodes }) => {
      const cycle = nodes.flatMap((node) => units.members.get(node)!).sort();
      return {
        cycle,
        severity: 'error',
        message: `Unresolved execution dependency cycle: ${cycle.join(', ')}.`,
      };
    });
}

type WavePlacementState = {
  inDegree: Map<NodeId, number>;
  waves: Wave[];
  processed: Set<NodeId>;
  unplacedComponents: NodeId[];
  nextWaveNumber: number;
};

/**
 * Metadata API package; components may share a supported co-deployment unit.
 */
export type Wave = {
  /** Wave number (1-based) */
  number: number;
  /** Components in this wave */
  components: NodeId[];
  /** Metadata about the wave */
  metadata: WaveMetadata;
};

/**
 * Wave metadata
 */
export type WaveMetadata = {
  /** Number of components */
  componentCount: number;
  /** Component types in this wave */
  types: MetadataType[];
  /** Maximum dependency depth in this wave */
  maxDepth: number;
  /** Whether this wave has unresolved execution cycles (not reference cycles). */
  hasCircularDeps: boolean;
  /** Estimated deployment time (seconds) */
  estimatedTime: number;
  /** Whether deployment must pause for a non-Metadata-API action at this wave. */
  requiresAction?: boolean;
  /** Typed actions resolved from repository rules. */
  requiredActions?: ResolvedWaveAction[];
};

/**
 * Wave generation result
 */
export type WaveResult = {
  /** Generated waves */
  waves: Wave[];
  /** Total number of components */
  totalComponents: number;
  /** Components that couldn't be placed (circular deps) */
  unplacedComponents: NodeId[];
  /** Circular dependencies detected */
  circularDependencies: CircularDependency[];
  /** Statistics */
  stats: WaveStats;
};

/**
 * Wave statistics
 */
export type WaveStats = {
  /** Total number of waves */
  totalWaves: number;
  /** Average components per wave */
  avgComponentsPerWave: number;
  /** Largest wave size */
  largestWaveSize: number;
  /** Smallest wave size */
  smallestWaveSize: number;
  /** Total estimated time (seconds) */
  totalEstimatedTime: number;
};

export type DeploymentOrderConflict = {
  component: NodeId;
  dependency: NodeId;
  componentStage: number;
  dependencyStage: number;
};

/** Informational type-priority inversions, not proof of an invalid deployment. */
export function collectDeploymentOrderConflicts(graph: DependencyGraph): DeploymentOrderConflict[] {
  const conflicts: DeploymentOrderConflict[] = [];
  for (const [component, dependencies] of graph) {
    const componentStage = getNodeDeploymentStage(component);
    for (const dependency of dependencies) {
      if (!graph.has(dependency)) continue;
      const dependencyStage = getNodeDeploymentStage(dependency);
      if (dependencyStage > componentStage) {
        conflicts.push({ component, dependency, componentStage, dependencyStage });
      }
    }
  }
  return conflicts.sort(
    (left, right) => left.component.localeCompare(right.component) || left.dependency.localeCompare(right.dependency)
  );
}

/**
 * Wave builder options
 */
export type WaveBuilderOptions = {
  /** Maximum components per wave (0 = unlimited) */
  maxComponentsPerWave?: number;
  /** Prefer metadata type order among dependency-ready units. */
  respectTypeOrder?: boolean;
  /** @deprecated Circular dependencies are never executable. */
  handleCircularDeps?: boolean;
  /** Structured dependency edges for risk-aware ordering inside a wave */
  dependencyEdges?: DependencyEdge[];
  /** Treat dependencies absent from the scanned graph as already available externally. */
  ignoreExternalDependencies?: boolean;
};

/**
 * Wave Builder
 *
 * Generates deployment waves using topological sort algorithm.
 * Each wave contains components that can be deployed in parallel.
 *
 * Algorithm:
 * 1. Calculate in-degree for all nodes
 * 2. Add nodes with in-degree 0 to first wave
 * 3. Remove those nodes and update in-degrees
 * 4. Repeat until all nodes are placed
 *
 * Performance: O(V + E)
 *
 * @example
 * const builder = new WaveBuilder({
 *   maxComponentsPerWave: 10000,
 *   respectTypeOrder: true
 * });
 *
 * const result = builder.generateWaves(graph);
 * console.log(`Generated ${result.waves.length} waves`);
 */
export class WaveBuilder {
  private options: Required<WaveBuilderOptions>;
  private readonly edgeTypesByFrom: Map<NodeId, Array<DependencyEdge['type']>>;

  public constructor(options: WaveBuilderOptions = {}) {
    this.options = {
      maxComponentsPerWave: options.maxComponentsPerWave ?? 0,
      respectTypeOrder: options.respectTypeOrder ?? true,
      handleCircularDeps: false,
      dependencyEdges: options.dependencyEdges ?? [],
      ignoreExternalDependencies: options.ignoreExternalDependencies ?? false,
    };
    this.edgeTypesByFrom = buildEdgeTypesByFrom(this.options.dependencyEdges);

    logger.debug('Initialized WaveBuilder', {
      maxComponentsPerWave: this.options.maxComponentsPerWave,
      respectTypeOrder: this.options.respectTypeOrder,
    });
  }

  /**
   * @ac US-038-AC-1: Generate waves from dependency graph
   * @ac US-038-AC-2: Each wave contains independent components
   * @ac US-038-AC-3: Components in wave N don't depend on wave N+1
   */
  public generateWaves(graph: DependencyGraph): WaveResult {
    for (const node of graph.keys()) getNodeDeploymentStage(node);
    const units = buildDeploymentUnits(graph, this.options.dependencyEdges);
    const limit = this.options.maxComponentsPerWave || Number.POSITIVE_INFINITY;
    for (const members of units.members.values()) {
      if (members.length > limit)
        throw new Error(`Co-deployment unit exceeds wave limit ${limit}: ${members.join(', ')}`);
    }
    const result = this.generateTopologyWaves(units.graph);
    const waves: Wave[] = [];
    for (const wave of result.waves) {
      let components: NodeId[] = [];
      for (const unit of wave.components) {
        const members = units.members.get(unit)!;
        if (components.length + members.length > limit) {
          waves.push(this.createWave(components, waves.length + 1, false));
          components = [];
        }
        components.push(...members);
      }
      if (components.length) waves.push(this.createWave(components, waves.length + 1, false));
    }
    return {
      ...result,
      waves,
      totalComponents: graph.size,
      unplacedComponents: result.unplacedComponents.flatMap((unit) => units.members.get(unit)!).sort(),
      circularDependencies: collectExecutionCycleDiagnostics(units),
      stats: calculateWaveStats(waves),
    };
  }

  private generateTopologyWaves(graph: DependencyGraph): WaveResult {
    const startTime = Date.now();
    const policy = this.getPlacementPolicy();
    const state = this.createPlacementState(graph);

    while (state.processed.size < graph.size) {
      const topologyStage = planTopologyStage({
        inDegree: state.inDegree,
        processed: state.processed,
        policy,
        comparePriority: (left, right) => this.compareWavePriority(left, right),
        getDeploymentStage: getNodeDeploymentStage,
      });
      if (topologyStage.orderedCandidates.length === 0) {
        state.unplacedComponents.push(...collectRemainingNodes(graph, state.processed).sort());
        break;
      }

      for (const chunk of topologyStage.chunks) {
        state.waves.push(this.createWave(chunk, state.nextWaveNumber, false));
        state.nextWaveNumber += 1;
        this.markProcessed(state.processed, chunk);
      }

      updateInDegreeForPlacedCandidates({
        graph,
        inDegree: state.inDegree,
        processed: state.processed,
        placedCandidates: topologyStage.orderedCandidates,
      });
    }

    const stats = calculateWaveStats(state.waves);

    const duration = Date.now() - startTime;
    logger.info('Wave generation completed', {
      waves: state.waves.length,
      components: state.processed.size,
      unplaced: state.unplacedComponents.length,
      durationMs: duration,
    });

    state.waves.sort((a, b) => a.number - b.number);

    return {
      waves: state.waves,
      totalComponents: graph.size,
      unplacedComponents: state.unplacedComponents,
      circularDependencies: [],
      stats,
    };
  }

  private createPlacementState(graph: DependencyGraph): WavePlacementState {
    return {
      inDegree: calculateInDegree(graph, this.options.ignoreExternalDependencies),
      waves: [],
      processed: new Set<NodeId>(),
      unplacedComponents: [],
      nextWaveNumber: 1,
    };
  }

  private getPlacementPolicy(): WavePlacementPolicy {
    return {
      maxComponentsPerWave: this.options.maxComponentsPerWave,
      respectTypeOrder: this.options.respectTypeOrder,
    };
  }

  private createWave(components: NodeId[], waveNumber: number, hasCircularDeps: boolean): Wave {
    return {
      number: waveNumber,
      components,
      metadata: assembleWaveMetadata(components, hasCircularDeps),
    };
  }

  private markProcessed(processed: Set<NodeId>, components: Iterable<NodeId>): void {
    for (const nodeId of components) {
      processed.add(nodeId);
    }
  }

  private compareWavePriority(a: NodeId, b: NodeId): number {
    return compareWavePriority(this.edgeTypesByFrom, a, b);
  }

  /**
   * Get wave by number
   */
  public getWave(result: WaveResult, waveNumber: number): Wave | undefined {
    return result.waves.find((w) => w.number === waveNumber);
  }

  /**
   * Get component wave number
   */
  public getComponentWave(result: WaveResult, componentId: NodeId): number | undefined {
    for (const wave of result.waves) {
      if (wave.components.includes(componentId)) {
        return wave.number;
      }
    }
    return undefined;
  }
}
