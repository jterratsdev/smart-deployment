import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { expect } from 'chai';
import { afterEach, beforeEach, describe, it } from 'mocha';
import {
  ForceIgnoreStagingService,
  type DeploymentWorkspace,
} from '../../../src/deployment/forceignore-staging-service.js';
import { WaveManifestService } from '../../../src/deployment/wave-manifest-service.js';
import { SfdxProjectDetector } from '../../../src/scanner/sfdx-project-detector.js';
import type { MetadataComponent } from '../../../src/types/metadata.js';
import { XmlMetadataValidator } from '../../../src/validators/xml-metadata-validator.js';

describe('Component and package API version boundary', () => {
  let projectRoot: string;
  let workspace: DeploymentWorkspace | undefined;
  const classPath = 'force-app/main/default/classes/Legacy.cls';
  const descriptorPath = `${classPath}-meta.xml`;

  beforeEach(async () => {
    projectRoot = await mkdtemp(path.join(tmpdir(), 'sd-component-api-boundary-'));
    await mkdir(path.dirname(path.join(projectRoot, classPath)), { recursive: true });
    await writeFile(
      path.join(projectRoot, 'sfdx-project.json'),
      JSON.stringify({ packageDirectories: [{ path: 'force-app', default: true }], sourceApiVersion: '68.0' })
    );
    await writeFile(path.join(projectRoot, classPath), 'public class Legacy {}');
  });

  afterEach(async () => {
    await workspace?.cleanup();
    workspace = undefined;
    await rm(projectRoot, { recursive: true, force: true });
  });

  for (const componentVersion of ['25.0', '30.0']) {
    it(`preserves component API ${componentVersion} while building a package for project API 68.0`, async () => {
      const descriptor = Buffer.from(
        '<?xml version="1.0" encoding="UTF-8"?>\r\n' +
          '<ApexClass xmlns="http://soap.sforce.com/2006/04/metadata">\r\n' +
          `  <apiVersion>${componentVersion}</apiVersion>\r\n  <status>Active</status>\r\n</ApexClass>\r\n`
      );
      await writeFile(path.join(projectRoot, descriptorPath), descriptor);
      const project = await SfdxProjectDetector.detect(projectRoot);
      expect(project.errors).to.deep.equal([]);
      expect(project.apiVersion).to.equal('68.0');

      const component: MetadataComponent = {
        type: 'ApexClass',
        name: 'Legacy',
        filePath: classPath,
        dependencies: new Set(),
        dependents: new Set(),
        priorityBoost: 0,
      };
      workspace = await new ForceIgnoreStagingService().prepare({ projectRoot, selectedComponents: [component] });
      expect(workspace.isStaged).to.equal(true);
      const stagedDescriptor = path.join(workspace.projectRoot, descriptorPath);
      const validation = await new XmlMetadataValidator().validateFile(stagedDescriptor);
      expect(validation.isValid, JSON.stringify(validation.errors)).to.equal(true);
      expect(validation.errors.filter((error) => error.severity === 'error')).to.deep.equal([]);
      expect(validation.warnings.length).to.be.greaterThan(0);
      expect(validation.suggestions.some((suggestion) => suggestion.autoFixable)).to.equal(false);

      const manifestPath = await new WaveManifestService().generateManifest({
        baseDir: workspace.projectRoot,
        waveNumber: 1,
        components: ['ApexClass:Legacy'],
        componentMap: new Map([['ApexClass:Legacy', component]]),
        apiVersion: project.apiVersion,
      });
      const manifest = await readFile(manifestPath, 'utf8');
      expect(manifest).to.include('<version>68.0</version>');
      expect(manifest).to.include('<members>Legacy</members>');
      expect(await readFile(stagedDescriptor)).to.deep.equal(descriptor);
      expect(await readFile(path.join(projectRoot, descriptorPath))).to.deep.equal(descriptor);
      expect(await readFile(path.join(workspace.projectRoot, 'sfdx-project.json'))).to.deep.equal(
        await readFile(path.join(projectRoot, 'sfdx-project.json'))
      );
    });
  }

  for (const [description, descriptor, errorType] of [
    ['malformed XML', '<ApexClass><apiVersion>30.0</ApexClass>', 'syntax'],
    [
      'malformed component API version',
      '<ApexClass><apiVersion>30.invalid</apiVersion><status>Active</status></ApexClass>',
      'version',
    ],
  ]) {
    it(`still blocks ${description} in a modern project`, async () => {
      await writeFile(path.join(projectRoot, descriptorPath), descriptor);
      const validation = await new XmlMetadataValidator().validateFile(path.join(projectRoot, descriptorPath));
      expect(validation.isValid).to.equal(false);
      expect(validation.errors.some((error) => error.type === errorType && error.severity === 'error')).to.equal(true);
    });
  }
});
