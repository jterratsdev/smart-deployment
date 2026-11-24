import type { AiEvaluationDefinition, MetadataComponent } from '../../types/metadata.js';
import type { SpecialDeploymentTargetLookup } from '../special-deployment-target-lookup.js';
import type { ProviderContext, SpecialDeploymentPhase, SpecialDeploymentProvider } from './provider-contract.js';
import { toComponentKey, normalizePath, projectRelativePath, withTargetOrg } from './provider-utils.js';

export class AiEvaluationProvider implements SpecialDeploymentProvider {
  public readonly kind = 'ai-evaluations' as const;
  public async plan(context: ProviderContext): Promise<SpecialDeploymentPhase> {
    const changedPaths = new Set(context.changedPaths.map(normalizePath));
    const evaluations = context.components
      .filter(isAiEvaluationDefinition)
      .map((component) => ({ component, relativePath: projectRelativePath(context.projectRoot, component.filePath) }))
      .filter(({ relativePath }) => !context.since || changedPaths.has(relativePath))
      .sort(
        (left, right) =>
          left.relativePath.localeCompare(right.relativePath) ||
          toComponentKey(left.component).localeCompare(toComponentKey(right.component))
      );
    const sourceSubjects = evaluationSourceSubjects(context, changedPaths);
    const precheckErrors = await findMissingEvaluationSubjects(
      evaluations,
      sourceSubjects,
      context.targetOrg,
      context.targetLookup
    );

    return {
      kind: 'ai-evaluations',
      label: 'Phase 4: AI evaluation metadata deploy',
      components: evaluations.map(({ component }) => toComponentKey(component)),
      changedPaths: evaluations.map(({ relativePath }) => relativePath),
      commands:
        evaluations.length > 0
          ? [
              {
                tool: 'sf',
                args: withTargetOrg(
                  ['project', 'deploy', 'start', '--manifest', '<generated-ai-evaluation-manifest>'],
                  context
                ),
                reason: 'Deploy AI evaluations after Agentforce bundle publish/precheck ordering.',
              },
            ]
          : [],
      skipped: evaluations.length === 0,
      skipReason: evaluations.length === 0 ? 'No changed AiEvaluationDefinition files detected.' : undefined,
      errors: precheckErrors,
      warnings:
        evaluations.length > 0 && !context.targetOrg
          ? ['AiEvaluationDefinition target-org subject lookup requires --target-org.']
          : undefined,
    };
  }
}

async function findMissingEvaluationSubjects(
  evaluations: Array<{ component: AiEvaluationDefinition; relativePath: string }>,
  sourceSubjects: ReadonlySet<string>,
  targetOrg: string | undefined,
  targetLookup: SpecialDeploymentTargetLookup
): Promise<string[]> {
  const errors: string[] = [];

  for (const { component, relativePath } of evaluations) {
    if (sourceSubjects.has(component.subjectName)) {
      continue;
    }

    const existsInTarget = targetOrg
      ? await targetLookup.hasEvaluationSubject(targetOrg, component.subjectName)
      : false;
    if (!existsInTarget) {
      errors.push(
        `${relativePath}: subjectName "${component.subjectName}" was not found in source Agentforce bundles or Bots.`
      );
    }
  }

  return errors;
}

function isAiEvaluationDefinition(component: MetadataComponent): component is AiEvaluationDefinition {
  return component.type === 'AiEvaluationDefinition';
}

function evaluationSourceSubjects(context: ProviderContext, changedPaths: ReadonlySet<string>): Set<string> {
  const subjects = new Set(
    context.components.filter((component) => component.type === 'Bot').map((component) => component.name)
  );

  for (const component of context.components) {
    if (
      component.type === 'AiAuthoringBundle' &&
      changedPaths.has(projectRelativePath(context.projectRoot, component.filePath))
    ) {
      subjects.add(component.name);
    }
  }

  return subjects;
}
