/**
 * Wave Validator - US-043
 *
 * @ac US-043-AC-1: Validate dependency order
 * @ac US-043-AC-2: Validate component limits
 * @ac US-043-AC-3: Validate test requirements
 * @ac US-043-AC-4: Validate no cycles within wave
 * @issue #43
 */
import type { DependencyEdge, DependencyGraph } from '../types/dependency.js';
import { getLogger } from '../utils/logger.js';
import type { Wave } from './wave-builder.js';
import { getNodeDeploymentStage } from './wave-priority-policy.js';
import { buildDeploymentUnits } from './deployment-units.js';

const logger = getLogger('WaveValidator');

function validateDependencyPlacement(
  graph: DependencyGraph,
  waveByComponent: ReadonlyMap<string, number>,
  unitByComponent: ReadonlyMap<string, string>
): string[] {
  const errors: string[] = [];
  for (const [component, dependencies] of graph) {
    const componentWave = waveByComponent.get(component);
    if (componentWave === undefined) {
      errors.push(`Component ${component} is not assigned to a wave`);
      continue;
    }
    for (const dependency of dependencies) {
      const dependencyWave = waveByComponent.get(dependency);
      if (dependency === component) {
        errors.push(`Unsupported self dependency ${component}`);
      } else if (!graph.has(dependency)) {
        errors.push(`Unresolved dependency ${dependency} required by ${component}`);
      } else if (dependencyWave === undefined) {
        errors.push(`Dependency ${dependency} required by ${component} is not assigned to a wave`);
      } else if (
        dependencyWave > componentWave ||
        (dependencyWave === componentWave && unitByComponent.get(component) !== unitByComponent.get(dependency))
      ) {
        errors.push(`${component} depends on ${dependency}, which is not in an earlier wave`);
      }
    }
  }
  return errors;
}

export class WaveValidator {
  public validateWaves(
    waves: Wave[],
    graph: DependencyGraph,
    edges: readonly DependencyEdge[] = []
  ): { isValid: boolean; errors: string[] } {
    const errors: string[] = [];
    const waveByComponent = new Map<string, number>();
    const units = buildDeploymentUnits(graph, edges);

    for (const wave of waves) {
      if (wave.components.length > 10_000) errors.push(`Wave ${wave.number} exceeds limit`);
      for (const component of wave.components) {
        if (waveByComponent.has(component)) errors.push(`Component ${component} is assigned to more than one wave`);
        waveByComponent.set(component, wave.number);
        try {
          getNodeDeploymentStage(component);
        } catch (error) {
          errors.push(error instanceof Error ? error.message : String(error));
        }
      }
    }

    errors.push(...validateDependencyPlacement(graph, waveByComponent, units.unitByComponent));

    for (const members of units.members.values()) {
      if (new Set(members.map((member) => waveByComponent.get(member))).size > 1) {
        errors.push(`Co-deployment unit is split across waves: ${members.join(', ')}`);
      }
    }

    for (const component of waveByComponent.keys()) {
      if (!graph.has(component)) errors.push(`Wave component ${component} is absent from the dependency graph`);
    }

    logger.info('Wave validation completed', { errors: errors.length });
    return { isValid: errors.length === 0, errors };
  }
}
