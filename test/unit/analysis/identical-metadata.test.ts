import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile, access } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect } from 'chai';
import { afterEach, beforeEach, describe, it } from 'mocha';
import { compareIdenticalMetadata, omitVerifiedMetadata } from '../../../src/analysis/identical-metadata.js';
import { refreshReferenceEvidence } from '../../../src/deployment/reference-evidence-preflight.js';
import { retrieveXmlSnapshot } from '../../../src/deployment/target-xml-snapshot.js';
import { DependencyGraphBuilder } from '../../../src/dependencies/dependency-graph-builder.js';
import { findDataQualityRuleComponentKeys } from '../../../src/deployment/data-quality-rule-guard.js';
import type { ScanResult } from '../../../src/services/metadata-scanner-service.js';
import type { MetadataComponent } from '../../../src/types/metadata.js';

describe('Target XML comparison', () => {
  let root: string;
  const target = { orgId: 'org', principal: 'user', apiVersion: '67.0' };
  const xml = '<Definition/>';
  const digest = createHash('sha256').update(xml).digest('hex');
  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'sd-comparison-test-'));
  });
  afterEach(async () => rm(root, { recursive: true, force: true }));
  async function component(type: MetadataComponent['type'], name: string, body = xml): Promise<MetadataComponent> {
    const dir = path.join(root, 'main', 'default', type + 's');
    await mkdir(dir, { recursive: true });
    const filePath = path.join(dir, name + '.' + type + '-meta.xml');
    await writeFile(filePath, body);
    return { name, type, filePath, dependencies: new Set(), dependents: new Set(), priorityBoost: 0 };
  }
  function scan(components: MetadataComponent[]): ScanResult {
    const builder = new DependencyGraphBuilder();
    builder.addComponents(components);
    return {
      components,
      dependencyResult: builder.build(),
      apiVersion: '67.0',
      projectRoot: root,
      executionTime: 0,
      errors: [],
      warnings: [],
    };
  }
  it('works across types and retains every changed rule behind the deployment guard', async () => {
    const input = scan(
      await Promise.all([
        component('DuplicateRule', 'Widget.First'),
        component('DuplicateRule', 'Widget.Second', xml + ' '),
        component('PermissionSet', 'Reviewer'),
      ])
    );
    const proof = await compareIdenticalMetadata(input, ['DuplicateRule', 'PermissionSet'], 'org', async (members) => ({
      target,
      retrieveId: 'test',
      digests: new Map(members.map((m) => [m.type + ':' + m.name, digest])),
    }));
    expect(proof?.skipped.map((x) => x.nodeId)).to.deep.equal(['DuplicateRule:Widget.First', 'PermissionSet:Reviewer']);
    const filtered = omitVerifiedMetadata(input, proof!);
    expect(findDataQualityRuleComponentKeys(filtered.components)).to.deep.equal(['DuplicateRule:Widget.Second']);
    expect([...filtered.dependencyResult.graph.keys()]).to.deep.equal(['DuplicateRule:Widget.Second']);
    expect(input.components.length).to.equal(3);
  });
  for (const external of [false, true]) {
    it(`rechecks comparison identity with no remaining references (initial external dependency: ${external})`, async () => {
      const omitted = await component('PermissionSet', 'Reviewer');
      if (external) omitted.dependencies.add('CustomObject:Widget');
      const input = scan([omitted, await component('PermissionSet', 'Remaining')]);
      input.dependencyResult.referenceResolutions = { target: external ? target : undefined, observations: [] };
      const filtered = omitVerifiedMetadata(input, {
        target,
        retrieveId: 'test',
        skipped: [{ nodeId: 'PermissionSet:Reviewer', sha256: digest }],
      });
      const analysis = filtered.dependencyResult;
      expect(analysis.referenceResolutions?.target).to.deep.equal(target);
      const requests: string[][] = [];
      const refreshed = await refreshReferenceEvidence(analysis, 'alias', target.apiVersion, {
        resolve: async (refs) => {
          requests.push([...refs]);
          return { target, observations: [] };
        },
      });
      expect(requests).to.deep.equal([[]]);
      expect(refreshed.referenceResolutions?.target).to.deep.equal(target);
      await Promise.all(
        [
          { ...target, orgId: 'other' },
          { ...target, principal: 'other' },
          { ...target, apiVersion: '68.0' },
          undefined,
        ].map(async (changed) => {
          const error = await refreshReferenceEvidence(analysis, 'alias', target.apiVersion, {
            resolve: async () => ({ target: changed, observations: [] }),
          }).catch((e: Error) => e);
          expect(error).to.be.instanceOf(Error).with.property('message').that.includes('target context changed');
        })
      );
    });
  }
  it('preserves direct and alias dependencies and multi-file sources', async () => {
    const [one, two, three, consumer] = await Promise.all(
      ['One', 'Two', 'Three', 'Consumer'].map(async (name) => component('PermissionSet', name))
    );
    consumer.dependencies.add('PermissionSet:One');
    await writeFile(path.join(path.dirname(three.filePath), 'Three.extra'), 'extra');
    const input = scan([one, two, three, consumer]);
    input.dependencyResult.executionGraph = new Map([['PermissionSet:Consumer', new Set(['PermissionSet:Two'])]]);
    const proof = await compareIdenticalMetadata(input, ['PermissionSet'], 'org', async (members) => {
      expect(members.map((m) => m.name)).to.deep.equal(['Consumer']);
      return { target, retrieveId: 'test', digests: new Map() };
    });
    expect(proof?.skipped).to.deep.equal([]);
  });
  it('rejects missing targets and invalid selectors before retrieval', async () => {
    const input = scan([await component('PermissionSet', 'One')]);
    await Promise.all(
      [undefined, 'org'].map(async (org) => {
        const error = await compareIdenticalMetadata(input, org ? ['*'] : ['PermissionSet'], org).catch(
          (e: Error) => e
        );
        expect(error).to.be.instanceOf(Error);
      })
    );
  });
  it('checks target identity, unique paths and completed retrieves and removes temporary sources', async () => {
    const member = {
      type: 'PermissionSet',
      name: 'Example',
      relativePath: path.join('main', 'default', 'permissionsets', 'Example.permissionset-meta.xml'),
    };
    await Promise.all(
      ['ok', 'duplicate', 'wrong-path', 'changed-user', 'incomplete', 'message'].map(async (mode) => {
        let calls = 0;
        let project = '';
        const result = await retrieveXmlSnapshot(
          [member],
          'alias',
          '67.0',
          async (args, cwd) => {
            project = cwd;
            expect(args.slice(-2)).to.deep.equal(['--metadata', 'PermissionSet:Example']);
            const filePath = path.join(cwd, 'force-app', member.relativePath);
            await mkdir(path.dirname(filePath), { recursive: true });
            await writeFile(filePath, xml);
            const file = {
              type: member.type,
              fullName: member.name,
              state: 'Created',
              filePath: mode === 'wrong-path' ? path.join(root, 'other') : filePath,
            };
            return JSON.stringify({
              status: 0,
              result: {
                success: true,
                status: 'Succeeded',
                id: 'id',
                done: mode !== 'incomplete',
                messages: mode === 'message' ? ['warning'] : [],
                files: mode === 'duplicate' ? [file, file] : [file],
              },
            });
          },
          async () => ({
            identity: async () => ({ ...target, principal: mode === 'changed-user' ? String(calls++) : 'user' }),
          })
        ).catch((e: Error) => e);
        expect(
          await access(project).then(
            () => true,
            () => false
          )
        ).to.equal(false);
        if (['changed-user', 'incomplete', 'message'].includes(mode)) expect(result).to.be.instanceOf(Error);
        else {
          if (result instanceof Error) throw result;
          expect(result.digests.get('PermissionSet:Example')).to.equal(mode === 'ok' ? digest : undefined);
        }
      })
    );
  });
});
