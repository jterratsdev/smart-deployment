import { expect } from 'chai';
import { describe, it } from 'mocha';
import { SpecialDeploymentPlanExecutor } from '../../../src/deployment/special-deployment-executor.js';
import type { SpecialDeploymentPlan } from '../../../src/deployment/special-deployment-plan.js';
import { createSpecialDeploymentProviders } from '../../../src/deployment/providers/provider-registry.js';

function plan(): SpecialDeploymentPlan {
  return {
    success: true,
    projectRoot: '/unused',
    apiVersion: '67.0',
    dryRun: false,
    autoActivate: true,
    warnings: [],
    errors: [],
    phases: [
      {
        kind: 'agentforce-publish',
        label: 'Publish',
        components: ['AiAuthoringBundle:Agent'],
        skipped: false,
        commands: [{ tool: 'sf', args: ['agent', 'publish', '-n', 'Agent'], reason: 'test' }],
      },
      {
        kind: 'agentforce-activate',
        label: 'Activate',
        components: ['AiAuthoringBundle:Agent'],
        skipped: false,
        commands: [
          {
            tool: 'sf',
            args: ['agent', 'activate', '-n', 'Agent', '--version', '<published-version:Agent>'],
            reason: 'test',
          },
        ],
      },
    ],
  };
}

describe('Special deployment provider isolation', () => {
  it('registers each planning phase once in dependency order', () => {
    expect(createSpecialDeploymentProviders().map((provider) => provider.kind)).to.deep.equal([
      'core-metadata',
      'agentforce-publish',
      'agentforce-activate',
      'ai-evaluations',
      'community-publish',
      'omnistudio-vlocity',
    ]);
  });

  it('does not reuse a published version from a preceding execution', async () => {
    const calls: string[][] = [];
    const executor = new SpecialDeploymentPlanExecutor({
      runCommand: async (command) => {
        calls.push(command.args);
        return { stdout: '{"result":{"version":12}}', stderr: '' };
      },
      forceIgnoreStagingService: {
        prepare: async () => ({ projectRoot: '/unused', isStaged: false, cleanup: async () => undefined }),
      },
    });
    const first = await executor.execute(plan());
    expect(first.success).to.equal(true);
    expect(first.publishedVersions).to.deep.equal([{ agent: 'Agent', version: '12' }]);
    const activationOnly = plan();
    activationOnly.phases.shift();
    const second = await executor.execute(activationOnly);
    expect(second.success).to.equal(false);
    expect(second.errors.join(' ')).to.include('not available for activation');
    expect(calls).to.have.length(2);
  });

  it('records downstream phases as skipped and preserves the failure exit code', async () => {
    const executor = new SpecialDeploymentPlanExecutor({
      runCommand: async () => {
        throw Object.assign(new Error('publish rejected'), { code: 17 });
      },
      forceIgnoreStagingService: {
        prepare: async () => ({ projectRoot: '/unused', isStaged: false, cleanup: async () => undefined }),
      },
    });
    const result = await executor.execute(plan());
    expect(result.success).to.equal(false);
    expect(result.exitCode).to.equal(17);
    expect(result.failedPhase).to.equal('agentforce-publish');
    expect(result.skippedPhases).to.deep.equal(['agentforce-activate']);
    expect(result.commands).to.have.length(1);
  });
});
