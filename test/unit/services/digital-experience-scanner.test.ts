import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as os from 'node:os';
import { expect } from 'chai';
import { beforeEach, afterEach, describe, it } from 'mocha';
import { scanDigitalExperiences } from '../../../src/services/scanners/digital-experience-scanner.js';

describe('Digital Experience inventory', () => {
  let root: string;
  const workspace = 'digitalExperiences/site/Portal';
  const item = `${workspace}/sfdc_cms__view/Home`;
  async function write(file: string, content: string) {
    await fs.mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await fs.writeFile(path.join(root, file), content);
  }
  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'digital-inventory-'));
    await write(
      `${workspace}/Portal.digitalExperience-meta.xml`,
      '<DigitalExperienceBundle><label>Portal</label></DigitalExperienceBundle>'
    );
    await write(`${item}/_meta.json`, JSON.stringify({ apiName: 'Home', type: 'sfdc_cms__view', path: '' }));
    await write(`${item}/content.json`, JSON.stringify({ type: 'sfdc_cms__view', contentBody: {} }));
    await write(
      'digitalExperienceConfigs/Portal.digitalExperienceConfig-meta.xml',
      '<DigitalExperienceConfig><label>Portal</label><space>site/Portal</space></DigitalExperienceConfig>'
    );
  });
  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it('uses native identities and keeps workspace prerequisites and configuration guards', async () => {
    const errors: string[] = [];
    const results = await scanDigitalExperiences(root, errors, () => false);
    expect(errors).to.deep.equal([]);
    expect(results.map((c) => `${c.type}:${c.name}`)).to.have.members([
      'DigitalExperienceBundle:site/Portal',
      'DigitalExperience:site/Portal.sfdc_cms__view/Home',
      'DigitalExperienceConfig:Portal',
    ]);
    expect([...results.find((c) => c.type === 'DigitalExperience')!.dependencies]).to.have.members([
      'DigitalExperienceBundle:site/Portal',
      'DigitalExperienceContentConfiguration:site%2FPortal.sfdc_cms__view%2FHome',
    ]);
    expect([...results.find((c) => c.type === 'DigitalExperienceConfig')!.dependencies]).to.include(
      'DigitalExperienceBundle:site/Portal'
    );
  });

  it('rejects a descriptor with an identity different from its source directory', async () => {
    await write(`${item}/_meta.json`, JSON.stringify({ apiName: 'Other', type: 'sfdc_cms__view', path: '' }));
    const errors: string[] = [];
    const result = await scanDigitalExperiences(root, errors, () => false);
    expect(errors).to.have.length(1);
    expect(result.map((c) => c.type)).to.deep.equal(['DigitalExperienceConfig']);
  });

  it('rejects partial content ignores and orphan content, but honors whole item ignores', async () => {
    const errors: string[] = [];
    await scanDigitalExperiences(root, errors, (file) => file === path.join(root, item, 'content.json'));
    expect(errors).to.have.length(1);
    const ignored = await scanDigitalExperiences(root, [], (file) => file.startsWith(path.join(root, item)));
    expect(ignored.map((c) => c.type)).not.to.include('DigitalExperience');
    await fs.unlink(path.join(root, item, '_meta.json'));
    const orphanErrors: string[] = [];
    await scanDigitalExperiences(root, orphanErrors, () => false);
    expect(orphanErrors).to.have.length(1);
  });
});
