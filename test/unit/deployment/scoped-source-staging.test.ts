import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { expect } from 'chai';
import { afterEach, beforeEach, describe, it } from 'mocha';
import {
  ForceIgnoreStagingService,
  type DeploymentWorkspace,
} from '../../../src/deployment/forceignore-staging-service.js';
import { type MetadataComponent } from '../../../src/types/metadata.js';
import { parseLayoutComponent } from '../../../src/services/scanners/experience-metadata-scanner.js';
import { DependencyGraphBuilder } from '../../../src/dependencies/dependency-graph-builder.js';
import { WaveValidator } from '../../../src/waves/wave-validator.js';

describe('Scoped source staging', () => {
  let projectRoot: string;
  let workspace: DeploymentWorkspace | undefined;
  const base = 'force-app/main/default/';

  beforeEach(async () => {
    projectRoot = await mkdtemp(path.join(tmpdir(), 'sd-scoped-source-'));
    await writeFile(
      path.join(projectRoot, 'sfdx-project.json'),
      JSON.stringify({
        packageDirectories: [{ path: 'force-app', default: true }, { path: 'other-package' }],
        sourceApiVersion: '66.0',
      })
    );
  });

  afterEach(async () => {
    await workspace?.cleanup();
    workspace = undefined;
    await rm(projectRoot, { recursive: true, force: true });
  });

  async function source(file: string, content = '<metadata/>'): Promise<string> {
    const relative = base + file;
    await mkdir(path.dirname(path.join(projectRoot, relative)), { recursive: true });
    await writeFile(path.join(projectRoot, relative), content);
    return relative;
  }

  async function stage(components: MetadataComponent[]): Promise<string[]> {
    workspace = await new ForceIgnoreStagingService().prepare({ projectRoot, selectedComponents: components });
    expect(workspace.isStaged).to.equal(true);
    return (await readdir(workspace.projectRoot, { recursive: true })).map(String).sort();
  }

  it('stages an empty selection as empty package directories', async () => {
    await source('classes/Excluded.cls');
    expect(await stage([])).to.deep.equal(['force-app', 'other-package', 'sfdx-project.json']);
  });

  it('stages a decomposed object translation with its fields and without other locales', async () => {
    const descriptor = await source('objectTranslations/Invoice__c-es/Invoice__c-es.objectTranslation-meta.xml');
    await source('objectTranslations/Invoice__c-es/Amount__c.fieldTranslation-meta.xml');
    await source('objectTranslations/Invoice__c-de/Invoice__c-de.objectTranslation-meta.xml');
    const files = await stage([component('ObjectTranslation', 'Invoice__c-es', descriptor)]);
    expect(files).to.include(base + 'objectTranslations/Invoice__c-es/Amount__c.fieldTranslation-meta.xml');
    expect(files.some((file) => file.includes('Invoice__c-de'))).to.equal(false);
  });

  it('preserves layout configuration and unresolved custom references through graph building and staging', async () => {
    const xml = `<Layout><relatedLists><relatedList>RelatedSolutionList</relatedList>
      <fields>SOLUTION.ISSUE</fields><fields>Missing__c</fields>
    </relatedLists></Layout>`;
    const relative = await source('layouts/Case-Details.layout-meta.xml', xml);
    const layout = await parseLayoutComponent(path.join(projectRoot, relative));
    const builder = new DependencyGraphBuilder();
    builder.addComponent(layout!);
    const analysis = builder.build();
    expect(analysis.components.get('Layout:Case-Details')!.facts).to.deep.equal(layout!.facts);
    const unresolved = 'LayoutRelatedListColumn:Case:RelatedSolutionList:Missing__c';
    expect(analysis.graph.get('Layout:Case-Details')!.has(unresolved)).to.equal(true);
    expect(analysis.graph.has(unresolved)).to.equal(false);
    const validation = new WaveValidator().validateWaves(
      [
        {
          number: 1,
          components: ['Layout:Case-Details'],
          metadata: {
            componentCount: 1,
            types: ['Layout'],
            maxDepth: 0,
            hasCircularDeps: false,
            estimatedTime: 0,
          },
        },
      ],
      analysis.graph
    );
    expect(validation.isValid).to.equal(false);
    expect(validation.errors).to.include(`Unresolved dependency ${unresolved} required by Layout:Case-Details`);
    expect(analysis.graph.get('Layout:Case-Details')!.has('SOLUTION.ISSUE')).to.equal(false);
    await stage([layout!]);
    expect(await readFile(path.join(workspace!.projectRoot, relative), 'utf8')).to.equal(xml);
  });

  it('does not recompose excluded children when selecting an object', async () => {
    const object = await source('objects/Invoice__c/Invoice__c.object-meta.xml');
    const excluded = await source('objects/Invoice__c/fields/Secret__c.field-meta.xml');
    const files = await stage([component('CustomObject', 'Invoice__c', object)]);
    expect(files).to.include(object).and.not.include(excluded);
  });

  it('stages a field without its parent definition or siblings', async () => {
    const parent = await source('objects/Invoice__c/Invoice__c.object-meta.xml');
    const selected = await source('objects/Invoice__c/fields/Amount__c.field-meta.xml');
    const sibling = await source('objects/Invoice__c/fields/Secret__c.field-meta.xml');
    const files = await stage([component('CustomField', 'Invoice__c.Amount__c', selected)]);
    expect(files).to.include(selected).and.not.include(parent).and.not.include(sibling);
  });

  for (const [type, directory, extension] of [
    ['LightningComponentBundle', 'lwc', 'js'],
    ['AuraDefinitionBundle', 'aura', 'cmp'],
    ['AuraDefinitionBundle', 'aura', 'intf'],
    ['AuraDefinitionBundle', 'aura', 'evt'],
  ] as const) {
    it(`copies only the selected ${type} ${extension} bundle including its supporting files`, async () => {
      const main = await source(`${directory}/selected/selected.${extension}`);
      const support = await source(`${directory}/selected/nested/support.js`);
      const sibling = await source(`${directory}/excluded/excluded.${extension}`);
      const files = await stage([component(type, 'selected', main)]);
      expect(files).to.include(main).and.include(support).and.not.include(sibling);
    });
  }

  it('copies the class companion without neighboring classes', async () => {
    const main = await source('classes/Selected.cls', 'public class Selected {}');
    const companion = await source('classes/Selected.cls-meta.xml');
    const sibling = await source('classes/Excluded.cls');
    const files = await stage([component('ApexClass', 'Selected', main)]);
    expect(files).to.include(main).and.include(companion).and.not.include(sibling);
    expect(await readFile(path.join(workspace!.projectRoot, main), 'utf8')).to.equal('public class Selected {}');
  });

  it('supports a selected bundle directory without including its siblings', async () => {
    const selected = await source('lwc/selected/selected.js');
    const excluded = await source('lwc/excluded/excluded.js');
    const files = await stage([component('LightningComponentBundle', 'selected', path.dirname(selected))]);
    expect(files).to.include(selected).and.not.include(excluded);
  });

  it('copies a GenAiPlannerBundle directory without neighboring planners', async () => {
    const selected = await source('genAiPlannerBundles/Selected/Selected.genAiPlannerBundle-meta.xml');
    const supporting = await source('genAiPlannerBundles/Selected/planner/planner.json', '{"flow":"SelectedFlow"}');
    const excluded = await source('genAiPlannerBundles/Excluded/Excluded.genAiPlannerBundle-meta.xml');
    const files = await stage([component('GenAiPlannerBundle', 'Selected', path.dirname(selected))]);
    expect(files).to.include(selected).and.include(supporting).and.not.include(excluded);
  });

  it('copies an expanded static resource and its descriptor without neighboring resources', async () => {
    const selected = await source('staticresources/Selected/nested/file.txt', 'resource');
    const descriptor = await source('staticresources/Selected.resource-meta.xml');
    const excluded = await source('staticresources/Excluded/file.txt');
    const files = await stage([component('StaticResource', 'Selected', descriptor)]);
    expect(files).to.include(selected).and.include(descriptor).and.not.include(excluded);
  });

  it('honors forceignore on companions', async () => {
    const main = await source('classes/Selected.cls');
    const companion = await source('classes/Selected.cls-meta.xml');
    const ignored = await source('classes/Ignored.cls');
    await writeFile(path.join(projectRoot, '.forceignore'), `${companion}\n${ignored}\n`);
    const files = await stage([component('ApexClass', 'Selected', main)]);
    expect(files).to.include(main).and.not.include(companion).and.not.include(ignored);
  });

  it('fails explicitly when selected source is forceignored', async () => {
    const main = await source('classes/Ignored.cls');
    await writeFile(path.join(projectRoot, '.forceignore'), `${main}\n`);
    let error: unknown;
    try {
      await stage([component('ApexClass', 'Ignored', main)]);
    } catch (caught) {
      error = caught;
    }
    expect((error as Error).message).to.include('Selected component source is forceignored: ApexClass:Ignored');
  });

  it('does not broaden selection when the package directory is the project root', async () => {
    await writeFile(
      path.join(projectRoot, 'sfdx-project.json'),
      JSON.stringify({ packageDirectories: [{ path: '.' }] })
    );
    const selected = await source('classes/Selected.cls');
    const excluded = await source('classes/Excluded.cls');
    const files = await stage([component('ApexClass', 'Selected', selected)]);
    expect(files).to.include(selected).and.not.include(excluded);
  });

  for (const filePath of ['../outside.cls', 'force-app/missing.cls', 'force-app']) {
    it(`rejects unsafe or nonconcrete source ${filePath}`, async () => {
      await mkdir(path.join(projectRoot, 'force-app'));
      let error: unknown;
      try {
        await stage([component('ApexClass', 'Selected', filePath)]);
      } catch (caught) {
        error = caught;
      }
      expect(error).to.be.instanceOf(Error);
    });
  }

  it('rejects symlink traversal to a sibling bundle', async () => {
    const main = await source('lwc/selected/selected.js');
    await source('lwc/excluded/excluded.js');
    await symlink('../excluded', path.join(projectRoot, base, 'lwc/selected/linked'));
    let error: unknown;
    try {
      await stage([component('LightningComponentBundle', 'selected', main)]);
    } catch (caught) {
      error = caught;
    }
    expect((error as Error).message).to.include('symbolic links');
  });

  it('rejects symlink traversal outside the project', async () => {
    await mkdir(path.join(projectRoot, base, 'classes'), { recursive: true });
    await symlink(tmpdir(), path.join(projectRoot, base, 'classes/escape'));
    let error: unknown;
    try {
      await stage([component('ApexClass', 'Selected', base + 'classes/escape')]);
    } catch (caught) {
      error = caught;
    }
    expect((error as Error).message).to.include('outside');
  });
});

function component(type: MetadataComponent['type'], name: string, filePath: string): MetadataComponent {
  return { type, name, filePath, dependencies: new Set(), dependents: new Set(), priorityBoost: 0 };
}
