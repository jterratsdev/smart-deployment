import { expect } from 'chai';
import { describe, it } from 'mocha';
import { buildCiPublishReportFacts } from '../../../src/reports/release-report-facts-factory.js';
import type { SpecialDeploymentPlan } from '../../../src/deployment/special-deployment-plan.js';

describe('Lifecycle receipt report evidence', () => {
  it('distinguishes recovered operations without inventing an exit code or shifting subsequent results', () => {
    const command = { tool: 'sf' as const, args: ['agent', 'publish'], reason: 'fixture' };
    const plan: SpecialDeploymentPlan = {
      success: true,
      projectRoot: '/unused',
      apiVersion: '67.0',
      dryRun: false,
      autoActivate: false,
      errors: [],
      warnings: [],
      phases: [
        {
          kind: 'agentforce-publish',
          label: 'Publish',
          skipped: false,
          components: ['AiAuthoringBundle:A', 'AiAuthoringBundle:B'],
          commands: [command, command],
        },
      ],
    };
    const facts = buildCiPublishReportFacts(plan, {
      success: false,
      completedPhases: [],
      skippedPhases: [],
      failedPhase: 'agentforce-publish',
      errors: ['failed'],
      commands: [
        {
          phaseKind: 'agentforce-publish',
          phaseLabel: 'Publish',
          command,
          success: true,
          resumed: true,
          stdout: '',
          stderr: '',
        },
        {
          phaseKind: 'agentforce-publish',
          phaseLabel: 'Publish',
          command,
          success: false,
          exitCode: 17,
          stdout: '',
          stderr: 'failed',
        },
      ],
    });
    expect(facts.phases[0].evidence).to.deep.equal([
      { tool: 'sf', operationId: 'agentforce-publish:1:recovered', exitCode: undefined },
      { tool: 'sf', operationId: 'agentforce-publish:2', exitCode: 17 },
    ]);
    expect(facts.phases[0].status).to.equal('failed');
  });
});
