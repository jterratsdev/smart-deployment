import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { expect } from 'chai';
import { beforeEach, afterEach, describe, it } from 'mocha';
import {
  DeploymentContextService,
  type DeploymentContextBuildOptions,
} from '../../../src/deployment/deployment-context-service.js';
import {
  DeploymentRunner,
  type DeploymentRunnerParams,
  type DeploymentRunnerResult,
} from '../../../src/deployment/deployment-runner.js';
import { StartExecutionService } from '../../../src/deployment/start-execution-service.js';
import { prepareNativePageExecution } from '../../../src/deployment/native-page-execution-context.js';
import type { ReferenceResolutionProvider } from '../../../src/types/reference-resolution.js';

class Runner extends DeploymentRunner {
  public calls: DeploymentRunnerParams[] = [];
  public override async execute(options: DeploymentRunnerParams): Promise<DeploymentRunnerResult> {
    this.calls.push(options);
    return { kind: 'completed', postconditions: [] };
  }
}

describe('Native page execution integration', () => {
  let root: string;
  const target = { orgId: 'org', principal: 'user', apiVersion: '67.0' };
  const base: ReferenceResolutionProvider = {
    resolve: async (references) => ({
      target,
      observations: references.map((reference) => ({ reference, status: 'target-unknown', reason: 'unverified' })),
    }),
  };
  const build = (provider: ReferenceResolutionProvider, options: DeploymentContextBuildOptions) =>
    new DeploymentContextService({
      referenceProvider: provider,
      loadSchemaObjectNames: async () => new Set(),
    }).buildContext(options);
  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'sd-native-page-execution-'));
    await mkdir(path.join(root, 'force-app/main/default/flexipages'), { recursive: true });
    await writeFile(
      path.join(root, 'sfdx-project.json'),
      JSON.stringify({ packageDirectories: [{ path: 'force-app', default: true }], sourceApiVersion: '67.0' })
    );
    await writeFile(
      path.join(root, 'force-app/main/default/flexipages/Page.flexipage-meta.xml'),
      '<FlexiPage><masterLabel>Page</masterLabel><type>AppPage</type><flexiPageRegions><name>main</name><type>Region</type><itemInstances><componentInstance><componentName>forceChatter:recordFeedContainer</componentName></componentInstance></itemInstances></flexiPageRegions></FlexiPage>'
    );
  });
  afterEach(async () => rm(root, { recursive: true, force: true }));

  it('rebuilds waves with scoped proof before executing and rechecks source before waves', async () => {
    const context = await build(base, { sourcePath: root, targetOrg: 'fixture' });
    expect(context.orderedWaves).to.have.length(0);
    let validations = 0;
    const runner = new Runner();
    const service = new StartExecutionService({
      referenceProvider: base,
      deploymentRunner: runner,
      prepareNativePages: (options, provider) =>
        prepareNativePageExecution(options, provider, {
          validate: async () => {
            validations++;
            return { succeeded: true, jobId: 'native-job' };
          },
          buildContext: build,
        }),
    });
    const result = await service.execute({
      dryRun: false,
      validateOnly: false,
      allowCycleRemediation: false,
      skipTests: true,
      targetOrg: 'fixture',
      sourcePath: root,
      deploymentContext: context,
      log: () => {},
    });
    expect(result.kind).to.equal('completed');
    expect(validations).to.equal(1);
    expect(context.orderedWaves.flatMap((wave) => wave.components)).to.deep.equal(['FlexiPage:Page']);
    expect(
      context.scanResult.dependencyResult.graph.get('FlexiPage:Page')?.has('forceChatter:recordFeedContainer')
    ).to.equal(true);
    expect(runner.calls).to.have.length(1);
    await writeFile(path.join(root, 'force-app/main/default/flexipages/Page.flexipage-meta.xml'), '<FlexiPage/>');
    let message = '';
    try {
      await runner.calls[0].verifyReferences?.();
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).to.include('source changed');
  });

  it('previews resolved waves only on explicit checkOnly and never calls the deployment runner', async () => {
    const context = await build(base, { sourcePath: root, targetOrg: 'fixture' });
    const runner = new Runner();
    const service = new StartExecutionService({
      referenceProvider: base,
      deploymentRunner: runner,
      prepareNativePages: (options, provider) =>
        prepareNativePageExecution(options, provider, {
          validate: async () => ({ succeeded: true, jobId: 'preview' }),
          buildContext: build,
        }),
    });
    const options = {
      dryRun: true,
      verifyReferences: true,
      validateOnly: false,
      allowCycleRemediation: false,
      skipTests: true,
      targetOrg: 'fixture',
      sourcePath: root,
      deploymentContext: context,
      log: () => {},
    };
    expect(context.orderedWaves).to.have.length(0);
    expect(await service.execute(options)).to.deep.equal({ kind: 'skipped', reason: 'dry-run' });
    expect(context.orderedWaves.flatMap((w) => w.components)).to.deep.equal(['FlexiPage:Page']);
    const invalid = await service.execute({ ...options, dryRun: false }).catch((error: Error) => error);
    expect(invalid).to.be.instanceOf(Error);
    expect(runner.calls).to.be.empty;
  });

  for (const flag of ['dryRun', 'validateOnly'] as const) {
    it(`does not run native validation for ${flag}`, async () => {
      const context = await build(base, { sourcePath: root, targetOrg: 'fixture' });
      const service = new StartExecutionService({
        prepareNativePages: async () => {
          throw new Error('unexpected native call');
        },
      });
      const result = await service.execute({
        dryRun: false,
        validateOnly: false,
        [flag]: true,
        allowCycleRemediation: false,
        skipTests: true,
        targetOrg: 'fixture',
        sourcePath: root,
        deploymentContext: context,
        log: () => {},
      });
      expect(result.kind).to.equal('skipped');
    });
  }

  it('rejects a target change while rebuilding the execution context', async () => {
    const context = await build(base, { sourcePath: root, targetOrg: 'fixture' });
    let message = '';
    try {
      await prepareNativePageExecution(
        {
          dryRun: false,
          validateOnly: false,
          allowCycleRemediation: false,
          skipTests: true,
          targetOrg: 'fixture',
          sourcePath: root,
          deploymentContext: context,
          log: () => {},
        },
        base,
        {
          validate: async () => ({ succeeded: true, jobId: 'job' }),
          buildContext: async (provider, options) => {
            const rebuilt = await build(provider, options);
            rebuilt.scanResult.dependencyResult.referenceResolutions!.target = { ...target, orgId: 'other' };
            return rebuilt;
          },
        }
      );
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).to.include('target context changed');
  });
});
