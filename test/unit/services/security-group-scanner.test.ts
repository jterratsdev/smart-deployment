import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { expect } from 'chai';
import { afterEach, beforeEach, describe, it } from 'mocha';
import { scanAdditionalMetadata } from '../../../src/services/scanners/additional-metadata-scanner.js';
import { WaveManifestService } from '../../../src/deployment/wave-manifest-service.js';

describe('Security group metadata inventory', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'sd-security-groups-'));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });
  async function source(file: string, xml: string): Promise<void> {
    const target = path.join(root, file);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, xml);
  }

  it('includes both group kinds in manifests and retains permission and muting prerequisites', async () => {
    await source(
      'groups/Support.group-meta.xml',
      '<Group><name>Support Team</name><doesIncludeBosses>true</doesIncludeBosses></Group>'
    );
    await source(
      'permissionsetgroups/Seller.permissionsetgroup-meta.xml',
      '<PermissionSetGroup><label>Seller</label><permissionSets>Read</permissionSets><mutingPermissionSets>Restricted</mutingPermissionSets></PermissionSetGroup>'
    );
    const errors: string[] = [];
    const components = await scanAdditionalMetadata(root, errors, () => false);
    expect(errors).to.deep.equal([]);
    expect(components).to.have.length(2);
    expect([...components.find((c) => c.type === 'PermissionSetGroup')!.dependencies]).to.have.members([
      'PermissionSet:Read',
      'MutingPermissionSet:Restricted',
    ]);
    const componentMap = new Map(components.map((c) => [`${c.type}:${c.name}`, c]));
    const manifest = await new WaveManifestService().generateManifest({
      baseDir: root,
      waveNumber: 1,
      components: [...componentMap.keys()],
      componentMap,
      apiVersion: '67.0',
    });
    const xml = await readFile(manifest, 'utf8');
    for (const token of [
      '<name>Group</name>',
      '<name>PermissionSetGroup</name>',
      '<members>Support</members>',
      '<members>Seller</members>',
    ])
      expect(xml).to.include(token);
  });

  it('honors ignores and reports invalid groups', async () => {
    await source('groups/Ignored.group-meta.xml', '<Group/>');
    await source('permissionsetgroups/Bad.permissionsetgroup-meta.xml', '<PermissionSetGroup/>');
    const errors: string[] = [];
    expect(await scanAdditionalMetadata(root, errors, (file) => file.includes('Ignored'))).to.deep.equal([]);
    expect(errors).to.have.length(1);
  });
});
