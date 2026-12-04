import { mkdtemp, mkdir, writeFile, rm, symlink } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect } from 'chai';
import { afterEach, beforeEach, describe, it } from 'mocha';
import { selectScopedSourceFiles } from '../../../src/deployment/scoped-source-selection.js';
import type { MetadataComponent } from '../../../src/types/metadata.js';

describe('Scoped Document source pairs', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'sd-document-pairs-'));
    await mkdir(path.join(root, 'documents', 'Images'), { recursive: true });
    await writeFile(path.join(root, 'documents', 'Images', 'Banner.document-meta.xml'), '<Document/>');
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });
  const component = (): MetadataComponent => ({
    type: 'Document',
    name: 'Images/Banner',
    filePath: path.join(root, 'documents', 'Images', 'Banner.document-meta.xml'),
    dependencies: new Set(),
    dependents: new Set(),
    priorityBoost: 0,
  });

  it('selects descriptor and extension-bearing content without neighboring files', async () => {
    await writeFile(path.join(root, 'documents', 'Images', 'Banner.jpg'), Buffer.from([0, 255, 1]));
    await writeFile(path.join(root, 'documents', 'Images', 'Banner2.jpg'), Buffer.from([2]));
    expect(await selectScopedSourceFiles(root, ['.'], [component()])).to.deep.equal([
      'documents/Images/Banner.document-meta.xml',
      'documents/Images/Banner.jpg',
    ]);
  });

  it('supports extensionless content and rejects ambiguous content matches', async () => {
    await writeFile(path.join(root, 'documents', 'Images', 'Banner'), Buffer.from([0]));
    expect(await selectScopedSourceFiles(root, ['.'], [component()])).to.have.length(2);
    await writeFile(path.join(root, 'documents', 'Images', 'Banner.png'), Buffer.from([0]));
    let error: unknown;
    try {
      await selectScopedSourceFiles(root, ['.'], [component()]);
    } catch (caught) {
      error = caught;
    }
    expect(error).to.be.instanceOf(Error);
  });

  it('rejects missing content and does not follow a content symlink', async () => {
    let missing: unknown;
    try {
      await selectScopedSourceFiles(root, ['.'], [component()]);
    } catch (caught) {
      missing = caught;
    }
    expect(missing).to.be.instanceOf(Error);
    await writeFile(path.join(root, 'other.jpg'), Buffer.from([0]));
    await symlink(path.join(root, 'other.jpg'), path.join(root, 'documents', 'Images', 'Banner.jpg'));
    let linked: unknown;
    try {
      await selectScopedSourceFiles(root, ['.'], [component()]);
    } catch (caught) {
      linked = caught;
    }
    expect(linked).to.be.instanceOf(Error);
  });
});
