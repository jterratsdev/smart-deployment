import { mkdtemp, mkdir, realpath, writeFile } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { SpecialDeploymentPlan } from '../../../src/deployment/special-deployment-plan.js';

export const lifecycleOrgId = '00D000000000001AAA';

export async function lifecycleFixture(): Promise<SpecialDeploymentPlan> {
  const projectRoot = await realpath(await mkdtemp(path.join(os.tmpdir(), 'lifecycle-state-test-')));
  await mkdir(path.join(projectRoot, 'force-app'));
  await writeFile(
    path.join(projectRoot, 'sfdx-project.json'),
    JSON.stringify({ packageDirectories: [{ path: 'force-app' }], sourceApiVersion: '67.0' })
  );
  await writeFile(path.join(projectRoot, 'force-app', 'example.txt'), 'fixture');
  return {
    success: true,
    projectRoot,
    apiVersion: '67.0',
    targetOrg: 'alias',
    dryRun: false,
    autoActivate: false,
    phases: [
      {
        kind: 'agentforce-publish',
        label: 'Publish',
        components: ['AiAuthoringBundle:Example'],
        skipped: false,
        commands: [
          {
            tool: 'sf',
            args: ['agent', 'publish', 'authoring-bundle', '-n', 'Example', '-o', 'alias'],
            reason: 'fixture',
          },
        ],
      },
    ],
    errors: [],
    warnings: [],
  };
}

export async function rejection(action: () => Promise<unknown>): Promise<string> {
  try {
    await action();
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error('Expected rejection');
}
