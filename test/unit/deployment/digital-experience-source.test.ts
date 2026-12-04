import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as os from 'node:os';
import { expect } from 'chai';
import { describe, it } from 'mocha';
import { selectScopedSourceFiles } from '../../../src/deployment/scoped-source-selection.js';
import type { MetadataComponent } from '../../../src/types/metadata.js';

describe('Digital Experience source ownership', () => {
  it('selects the workspace descriptor separately from individual content and adjacent workspaces', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'digital-source-'));
    const base = 'force-app/main/default/digitalExperiences/site/Portal';
    const files = [
      `${base}/Portal.digitalExperience-meta.xml`,
      `${base}/sfdc_cms__view/Home/_meta.json`,
      `${base}/sfdc_cms__view/Home/content.json`,
      `${base}/sfdc_cms__view/Home/styles/style.css`,
      `${base}/sfdc_cms__view/Home2/_meta.json`,
      `${base}Other/PortalOther.digitalExperience-meta.xml`,
    ];
    try {
      await Promise.all(
        files.map(async (file) => {
          await fs.mkdir(path.dirname(path.join(root, file)), { recursive: true });
          await fs.writeFile(path.join(root, file), '{}');
        })
      );
      const bundle: MetadataComponent = {
        type: 'DigitalExperienceBundle',
        name: 'site/Portal',
        filePath: path.join(root, files[0]),
        dependencies: new Set(),
        dependents: new Set(),
        priorityBoost: 0,
      };
      const item: MetadataComponent = {
        ...bundle,
        type: 'DigitalExperience',
        name: 'site/Portal.sfdc_cms__view/Home',
        filePath: path.join(root, files[1]),
      };
      expect(await selectScopedSourceFiles(root, ['force-app'], [bundle])).to.deep.equal([files[0]]);
      expect(await selectScopedSourceFiles(root, ['force-app'], [item])).to.have.members(files.slice(1, 4));
      let rejected = false;
      try {
        await selectScopedSourceFiles(root, ['force-app'], [{ ...item, name: 'site/PortalOther.sfdc_cms__view/Home' }]);
      } catch {
        rejected = true;
      }
      expect(rejected).to.equal(true);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});
