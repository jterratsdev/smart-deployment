import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect } from 'chai';
import { afterEach, describe, it } from 'mocha';
import { MetadataScannerService } from '../../../src/services/metadata-scanner-service.js';
import { resolveAnalysisReferences } from '../../../src/analysis/reference-resolution-service.js';
import { getExecutionGraph } from '../../../src/dependencies/reference-resolution.js';
import { WaveBuilder } from '../../../src/waves/wave-builder.js';
import { WaveValidator } from '../../../src/waves/wave-validator.js';
import { WaveManifestService } from '../../../src/deployment/wave-manifest-service.js';
import { prepareExecutionRemediation } from '../../../src/deployment/deployment-plan-guard.js';

describe('Generic Aura co-deployment source integration', () => {
  const roots: string[] = [];
  afterEach(async () => {
    await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  });

  for (const prefix of ['Parcel', 'Observatory']) {
    it(`plans and packages the ${prefix} source chain atomically without name-specific rules`, async () => {
      const fixture = await createFixture(prefix);
      roots.push(fixture.root);
      const { analysis, graph, plan } = await analyze(fixture.root);
      expect(plan.unplacedComponents).to.deep.equal([]);
      expect(plan.circularDependencies).to.deep.equal([]);
      expect(plan.waves).to.have.length(2);
      expect(plan.waves[0].components).to.have.members(fixture.unit);
      expect(plan.waves[1].components).to.deep.equal([`PermissionSet:${prefix}Reader`]);
      expect(new WaveValidator().validateWaves(plan.waves, graph, analysis.edges).errors).to.deep.equal([]);
      expect(analysis.graph.get(`CustomObject:${prefix}__c`)).to.include(`FlexiPage:${prefix}Workspace`);
      expect(analysis.graph.get(`AuraDefinitionBundle:${prefix.toLowerCase()}Card`)).to.include(
        `ApexClass:${prefix}Controller`
      );

      const manifestPath = await new WaveManifestService().generateManifest({
        baseDir: fixture.root,
        waveNumber: 1,
        components: plan.waves[0].components,
        componentMap: analysis.components,
        apiVersion: '68.0',
      });
      const manifest = await readFile(manifestPath, 'utf8');
      for (const id of fixture.unit) expect(manifest).to.include(`<members>${id.split(':')[1]}</members>`);
      expect(manifest).to.include('<name>AuraDefinitionBundle</name>');
      expect(manifest).not.to.include('<name>PermissionSet</name>');
      expect(await readFile(fixture.controllerFile, 'utf8')).to.equal(fixture.controllerSource);
    });
  }

  it('retains an unresolved external controller prerequisite rather than deploying an incomplete unit', async () => {
    const fixture = await createFixture('Telemetry', true);
    roots.push(fixture.root);
    const { graph, plan } = await analyze(fixture.root);
    expect(graph.get('ApexClass:TelemetryController')).to.include('ApexClass:ExternalGateway');
    expect(plan.waves).to.deep.equal([]);
    expect(plan.unplacedComponents).to.have.members([...fixture.unit, 'PermissionSet:TelemetryReader']);
  });

  it('does not reuse forward co-deployment compatibility as a destructive plan', async () => {
    const fixture = await createFixture('Archive');
    roots.push(fixture.root);
    const { analysis, graph, plan } = await analyze(fixture.root);
    expect(plan.unplacedComponents).to.deep.equal([]);
    expect(() =>
      prepareExecutionRemediation({
        graph,
        edges: analysis.edges,
        components: analysis.components,
        waves: plan.waves,
        destructive: true,
        allowCycleRemediation: false,
        log: () => undefined,
      })
    ).to.throw('Deleting co-deployment units requires a separate deactivation plan');
  });
});

async function analyze(root: string) {
  const scan = await new MetadataScannerService().scan({ sourcePath: root });
  expect(scan.errors).to.deep.equal([]);
  const analysis = await resolveAnalysisReferences(scan.dependencyResult, { apiVersion: scan.apiVersion });
  const graph = getExecutionGraph(analysis);
  const plan = new WaveBuilder({ dependencyEdges: analysis.edges }).generateWaves(graph);
  return { analysis, graph, plan };
}

async function createFixture(prefix: string, hasExternalDependency = false) {
  const root = await mkdtemp(path.join(tmpdir(), 'sd-generic-aura-unit-'));
  const write = async (relative: string, content: string): Promise<void> => {
    const file = path.join(root, relative);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, content);
  };
  const base = 'force-app/main/default';
  const object = `${prefix}__c`;
  const page = `${prefix}Workspace`;
  const bundle = `${prefix.toLowerCase()}Card`;
  const controller = `${prefix}Controller`;
  const controllerSource = `public class ${controller} {
    public static ${object} sample() {
      ${object} record = new ${object}();
      ${hasExternalDependency ? 'ExternalGateway.refresh();' : ''}
      return record;
    }
  }`;
  await write(
    'sfdx-project.json',
    JSON.stringify({ packageDirectories: [{ path: 'force-app', default: true }], sourceApiVersion: '68.0' })
  );
  await write(
    `${base}/objects/${object}/${object}.object-meta.xml`,
    `<CustomObject>
    <label>${prefix}</label><pluralLabel>${prefix} Records</pluralLabel><sharingModel>ReadWrite</sharingModel>
    <deploymentStatus>Deployed</deploymentStatus><nameField><label>Name</label><type>Text</type></nameField>
    <actionOverrides><actionName>View</actionName><content>${page}</content><formFactor>Large</formFactor><type>Flexipage</type></actionOverrides>
  </CustomObject>`
  );
  await write(
    `${base}/objects/${object}/fields/Score__c.field-meta.xml`,
    '<CustomField><fullName>Score__c</fullName><label>Score</label><type>Number</type><precision>8</precision><scale>0</scale></CustomField>'
  );
  await write(
    `${base}/flexipages/${page}.flexipage-meta.xml`,
    `<FlexiPage>
    <masterLabel>${prefix} Workspace</masterLabel><type>RecordPage</type><sobjectType>${object}</sobjectType>
    <flexiPageRegions><name>main</name><type>Region</type><itemInstances><componentInstance><componentName>c:${bundle}</componentName></componentInstance></itemInstances></flexiPageRegions>
  </FlexiPage>`
  );
  await write(
    `${base}/aura/${bundle}/${bundle}.cmp`,
    `<aura:component controller="${controller}" implements="flexipage:availableForRecordHome,force:hasRecordId" access="global"/>`
  );
  await write(`${base}/classes/${controller}.cls`, controllerSource);
  await write(
    `${base}/classes/${controller}.cls-meta.xml`,
    '<ApexClass><apiVersion>60.0</apiVersion><status>Active</status></ApexClass>'
  );
  await write(
    `${base}/permissionsets/${prefix}Reader.permissionset-meta.xml`,
    `<PermissionSet><label>${prefix} Reader</label><objectPermissions><allowRead>true</allowRead><object>${object}</object></objectPermissions></PermissionSet>`
  );
  return {
    root,
    controllerFile: path.join(root, base, 'classes', `${controller}.cls`),
    controllerSource,
    unit: [
      `CustomObject:${object}`,
      `CustomField:${object}.Score__c`,
      `FlexiPage:${page}`,
      `AuraDefinitionBundle:${bundle}`,
      `ApexClass:${controller}`,
    ],
  };
}
