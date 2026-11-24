import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { expect } from 'chai';
import { afterEach, beforeEach, describe, it } from 'mocha';
import { ProjectAnalysisService } from '../../../src/analysis/project-analysis-service.js';

describe('Scoped metadata regression issues 270, 272 and 273', () => {
  let root: string;
  async function source(relative: string, xml: string): Promise<void> {
    const file = path.join(root, 'force-app/main/default', relative);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, xml);
  }

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'sd-scope-regressions-'));
    await writeFile(
      path.join(root, 'sfdx-project.json'),
      JSON.stringify({ packageDirectories: [{ path: 'force-app', default: true }], sourceApiVersion: '67.0' })
    );
  });

  afterEach(async () => rm(root, { recursive: true, force: true }));

  async function analyze(includedComponents: string[]) {
    await writeFile(path.join(root, 'scope.json'), JSON.stringify({ scope: { includedComponents } }));
    return new ProjectAnalysisService().buildAnalysis({
      sourcePath: root,
      commitScope: { manifestPath: 'scope.json' },
    });
  }

  it('keeps scoped flows and their permission set while excluding unrelated Apex', async () => {
    await Promise.all([
      source('flows/First.flow-meta.xml', '<Flow><label>First</label><status>Active</status></Flow>'),
      source('flows/Second.flow-meta.xml', '<Flow><label>Second</label><status>Active</status></Flow>'),
      source(
        'permissionsets/FlowAccess.permissionset-meta.xml',
        '<PermissionSet><label>Access</label><flowAccesses><enabled>true</enabled><flow>First</flow></flowAccesses><flowAccesses><enabled>true</enabled><flow>Second</flow></flowAccesses></PermissionSet>'
      ),
      source('classes/Unrelated.cls', 'public class Unrelated {}'),
    ]);
    const expected = ['Flow:First', 'Flow:Second', 'PermissionSet:FlowAccess'];
    const result = await analyze(expected);
    expect(result.scanResult.errors).to.deep.equal([]);
    expect(result.waveResult.waves.flatMap((wave) => wave.components).sort()).to.deep.equal(expected);
    expect(result.waveResult.unplacedComponents).to.deep.equal([]);
  });

  it('includes roles and decomposed fields and validation rules in a scoped plan', async () => {
    await Promise.all([
      source('roles/Operations.role-meta.xml', '<Role><name>Operations</name></Role>'),
      source(
        'objects/Parcel__c/Parcel__c.object-meta.xml',
        '<CustomObject><label>Parcel</label><pluralLabel>Parcels</pluralLabel></CustomObject>'
      ),
      source(
        'objects/Parcel__c/fields/Code__c.field-meta.xml',
        '<CustomField><fullName>Code__c</fullName><label>Code</label><type>Text</type><length>20</length></CustomField>'
      ),
      source(
        'objects/Parcel__c/validationRules/RequireCode.validationRule-meta.xml',
        '<ValidationRule><fullName>RequireCode</fullName><active>true</active><errorConditionFormula>ISBLANK(Code__c)</errorConditionFormula><errorMessage>Code required</errorMessage></ValidationRule>'
      ),
    ]);
    const expected = [
      'CustomField:Parcel__c.Code__c',
      'CustomObject:Parcel__c',
      'Role:Operations',
      'ValidationRule:Parcel__c.RequireCode',
    ];
    const result = await analyze(expected);
    expect(result.scanResult.errors).to.deep.equal([]);
    expect(result.waveResult.waves.flatMap((wave) => wave.components).sort()).to.deep.equal(expected);
    expect(result.waveResult.unplacedComponents).to.deep.equal([]);
  });

  it('orders an acyclic referenced FlexiPage before its object activation', async () => {
    await Promise.all([
      source(
        'objects/Parcel__c/Parcel__c.object-meta.xml',
        '<CustomObject><label>Parcel</label><pluralLabel>Parcels</pluralLabel><actionOverrides><actionName>View</actionName><content>Parcel_Page</content><type>Flexipage</type><formFactor>Large</formFactor></actionOverrides></CustomObject>'
      ),
      source(
        'flexipages/Parcel_Page.flexipage-meta.xml',
        '<FlexiPage><masterLabel>Parcel</masterLabel><type>RecordPage</type></FlexiPage>'
      ),
    ]);
    const result = await analyze(['CustomObject:Parcel__c', 'FlexiPage:Parcel_Page']);
    const waves = result.waveResult.waves;
    expect(result.scanResult.dependencyResult.graph.get('CustomObject:Parcel__c')).to.include('FlexiPage:Parcel_Page');
    const pageWave = waves.findIndex((wave) => wave.components.includes('FlexiPage:Parcel_Page'));
    const objectWave = waves.findIndex((wave) => wave.components.includes('CustomObject:Parcel__c'));
    expect(pageWave).to.be.at.least(0);
    expect(objectWave).to.be.greaterThan(pageWave);
  });
});
