import { mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import * as path from 'node:path';
import { expect } from 'chai';
import { afterEach, describe, it } from 'mocha';
import { buildLifecycleContext } from '../../../src/deployment/lifecycle-plan-fingerprint.js';
import type { SpecialDeploymentPlan } from '../../../src/deployment/special-deployment-plan.js';
import { lifecycleFixture, lifecycleOrgId, rejection } from './lifecycle-test-fixture.js';

describe('Lifecycle plan/source fingerprint', () => {
  const roots: string[] = [];
  async function fixture(): Promise<SpecialDeploymentPlan> {
    const plan = await lifecycleFixture();
    roots.push(plan.projectRoot);
    return plan;
  }
  afterEach(async () => {
    await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  });

  it('normalizes target aliases while binding canonical identity', async () => {
    const plan = await fixture();
    const initial = await buildLifecycleContext(plan, lifecycleOrgId);
    plan.targetOrg = 'different-alias';
    plan.phases[0].commands[0].args[6] = 'different-alias';
    expect(await buildLifecycleContext(plan, lifecycleOrgId)).to.deep.equal(initial);
    expect((await buildLifecycleContext(plan, '00D000000000002AAA')).orgId).not.to.equal(initial.orgId);
  });
  it('changes when source contents, config or activation intent changes', async () => {
    const plan = await fixture();
    const initial = await buildLifecycleContext(plan, lifecycleOrgId);
    await writeFile(path.join(plan.projectRoot, 'force-app', 'example.txt'), 'changed');
    const changed = await buildLifecycleContext(plan, lifecycleOrgId);
    expect(changed.planFingerprint).not.to.equal(initial.planFingerprint);
    await writeFile(path.join(plan.projectRoot, '.forceignore'), 'ignored');
    expect((await buildLifecycleContext(plan, lifecycleOrgId)).planFingerprint).not.to.equal(changed.planFingerprint);
    plan.autoActivate = true;
    expect((await buildLifecycleContext(plan, lifecycleOrgId)).planFingerprint).not.to.equal(initial.planFingerprint);
  });
  it('includes every package directory and ignores lifecycle state outside packages', async () => {
    const plan = await fixture();
    await mkdir(path.join(plan.projectRoot, 'second'));
    await writeFile(
      path.join(plan.projectRoot, 'sfdx-project.json'),
      JSON.stringify({ packageDirectories: [{ path: 'force-app' }, { path: 'second' }] })
    );
    const initial = await buildLifecycleContext(plan, lifecycleOrgId);
    await writeFile(path.join(plan.projectRoot, 'state.jsonl'), 'not-source');
    expect(await buildLifecycleContext(plan, lifecycleOrgId)).to.deep.equal(initial);
    await writeFile(path.join(plan.projectRoot, 'second', 'test.txt'), 'new');
    expect((await buildLifecycleContext(plan, lifecycleOrgId)).planFingerprint).not.to.equal(initial.planFingerprint);
  });
  it('rejects escaping package directories and symlinked source', async () => {
    const plan = await fixture();
    await symlink(path.join(plan.projectRoot, 'sfdx-project.json'), path.join(plan.projectRoot, 'force-app', 'linked'));
    expect(await rejection(() => buildLifecycleContext(plan, lifecycleOrgId))).to.include('symlink');
    await writeFile(
      path.join(plan.projectRoot, 'sfdx-project.json'),
      JSON.stringify({ packageDirectories: [{ path: '../outside' }] })
    );
    expect(await rejection(() => buildLifecycleContext(plan, lifecycleOrgId))).to.include('inside');
  });

  it('rejects missing package sources without exposing local paths', async () => {
    const plan = await fixture();
    await rm(path.join(plan.projectRoot, 'force-app'), { recursive: true });
    const message = await rejection(() => buildLifecycleContext(plan, lifecycleOrgId));
    expect(message).to.equal('Lifecycle source files could not be read safely.');
    expect(message).not.to.include(plan.projectRoot);
  });

  it('ignores presentation changes but binds command and phase order', async () => {
    const plan = await fixture();
    const original = await buildLifecycleContext(plan, lifecycleOrgId);
    plan.phases[0].label = 'Another language';
    plan.phases[0].commands[0].reason = 'Explanation';
    plan.warnings.push('Diagnostic');
    expect(await buildLifecycleContext(plan, lifecycleOrgId)).to.deep.equal(original);
    plan.phases[0].commands[0].args.push('--json');
    expect((await buildLifecycleContext(plan, lifecycleOrgId)).planFingerprint).not.to.equal(original.planFingerprint);
  });
});
