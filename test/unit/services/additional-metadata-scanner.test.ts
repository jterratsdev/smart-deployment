import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect } from 'chai';
import { afterEach, describe, it } from 'mocha';
import { scanAdditionalMetadata } from '../../../src/services/scanners/additional-metadata-scanner.js';

describe('additional metadata scanner', () => {
  const tempDirectories: string[] = [];

  it('discovers report type API identities and their base field dependencies', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'report-type-inventory-'));
    tempDirectories.push(root);
    const directory = path.join(root, 'reportTypes');
    await mkdir(directory);
    const file = path.join(directory, 'Invoice_Report.reportType-meta.xml');
    await writeFile(
      file,
      '<ReportType><baseObject>Invoice__c</baseObject><label>Invoice report</label><sections><columns><table>Invoice__c</table><field>Total__c</field></columns></sections></ReportType>'
    );
    const errors: string[] = [];
    const components = await scanAdditionalMetadata(root, errors, () => false);
    expect(components.map(({ type, name }) => `${type}:${name}`)).to.deep.equal(['ReportType:Invoice_Report']);
    expect([...components[0].dependencies]).to.have.members([
      'CustomObject:Invoice__c',
      'CustomField:Invoice__c.Total__c',
    ]);
    expect(errors).to.deep.equal([]);
    expect(await scanAdditionalMetadata(root, [], (candidate) => candidate === file)).to.deep.equal([]);
  });

  it('discovers object translation containers with decomposed field prerequisites', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'object-translation-inventory-'));
    tempDirectories.push(root);
    const directory = path.join(root, 'objectTranslations', 'Invoice__c-es_MX');
    await mkdir(directory, { recursive: true });
    await writeFile(
      path.join(directory, 'Invoice__c-es_MX.objectTranslation-meta.xml'),
      '<CustomObjectTranslation><layouts><layout>Invoice Layout</layout></layouts></CustomObjectTranslation>'
    );
    await writeFile(
      path.join(directory, 'Amount__c.fieldTranslation-meta.xml'),
      '<CustomFieldTranslation><name>Amount__c</name></CustomFieldTranslation>'
    );
    const errors: string[] = [];
    const components = await scanAdditionalMetadata(root, errors, () => false);
    expect(components.map(({ type, name }) => `${type}:${name}`)).to.deep.equal(['ObjectTranslation:Invoice__c-es_MX']);
    expect([...components[0].dependencies]).to.have.members([
      'CustomObject:Invoice__c',
      'Layout:Invoice__c-Invoice Layout',
      'CustomField:Invoice__c.Amount__c',
    ]);
    expect(errors).to.deep.equal([]);
    const filtered = await scanAdditionalMetadata(root, [], (file) => file.endsWith('.fieldTranslation-meta.xml'));
    expect([...filtered[0].dependencies]).not.to.include('CustomField:Invoice__c.Amount__c');
    expect(
      await scanAdditionalMetadata(root, [], (file) => file.endsWith('.objectTranslation-meta.xml'))
    ).to.deep.equal([]);
  });

  it('discovers static resources from descriptors without treating payload files as components', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'static-resource-inventory-'));
    tempDirectories.push(root);
    const directory = path.join(root, 'staticresources');
    await mkdir(path.join(directory, 'Scripts'), { recursive: true });
    await writeFile(
      path.join(directory, 'Logo.resource-meta.xml'),
      '<StaticResource><contentType>image/png</contentType></StaticResource>'
    );
    await writeFile(path.join(directory, 'Logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    await writeFile(
      path.join(directory, 'Scripts.resource-meta.xml'),
      '<StaticResource><contentType>application/zip</contentType></StaticResource>'
    );
    await writeFile(path.join(directory, 'Scripts', 'main.js'), 'export const loaded = true;');
    await writeFile(path.join(directory, 'Scripts', 'Nested.resource-meta.xml'), '<StaticResource/>');
    const errors: string[] = [];
    const components = await scanAdditionalMetadata(root, errors, () => false);
    expect(components.map(({ type, name }) => `${type}:${name}`)).to.have.members([
      'StaticResource:Logo',
      'StaticResource:Scripts',
    ]);
    expect(components.every((component) => component.filePath.endsWith('.resource-meta.xml'))).to.equal(true);
    expect(errors).to.deep.equal([]);
    const filtered = await scanAdditionalMetadata(root, [], (file) => file.endsWith('Logo.resource-meta.xml'));
    expect(filtered.map((component) => component.name)).to.deep.equal(['Scripts']);
  });

  it('discovers UI definitions with canonical identities and object-scoped names', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ui-definitions-'));
    tempDirectories.push(root);
    const files = [
      ['tabs/Bear__c.tab-meta.xml', '<CustomTab><customObject>true</customObject></CustomTab>'],
      ['applications/Bears.app-meta.xml', '<CustomApplication><tabs>Bear__c</tabs></CustomApplication>'],
      [
        'quickActions/Bear__c.Edit.quickAction-meta.xml',
        '<QuickAction><lightningComponent>c:Editor</lightningComponent></QuickAction>',
      ],
      ['objects/Bear__c/recordTypes/Wild.recordType-meta.xml', '<RecordType><active>true</active></RecordType>'],
      ['objects/Bear__c/webLinks/Help.webLink-meta.xml', '<WebLink><url>https://example.com</url></WebLink>'],
      ['tabs/Broken.tab-meta.xml', '<CustomTab>'],
    ];
    for (const [file, xml] of files) {
      await mkdir(path.dirname(path.join(root, file)), { recursive: true });
      await writeFile(path.join(root, file), xml);
    }
    const errors: string[] = [];
    const components = await scanAdditionalMetadata(root, errors, () => false);
    expect(components.map((c) => `${c.type}:${c.name}`)).to.have.members([
      'CustomTab:Bear__c',
      'LightningApp:Bears',
      'QuickAction:Bear__c.Edit',
      'RecordType:Bear__c.Wild',
      'WebLink:Bear__c.Help',
    ]);
    expect([...components.find((c) => c.type === 'LightningApp')!.dependencies]).to.deep.equal(['CustomTab:Bear__c']);
    expect(errors).to.have.length(1);
    expect(await scanAdditionalMetadata(root, [], () => true)).to.deep.equal([]);
  });

  afterEach(async () => {
    await Promise.all(
      tempDirectories.splice(0).map(async (directory) => rm(directory, { recursive: true, force: true }))
    );
  });

  it('discovers the CustomLabels source file as one container and ignores other label files', async () => {
    const packagePath = await mkdtemp(path.join(os.tmpdir(), 'additional-metadata-labels-'));
    tempDirectories.push(packagePath);
    const labelsDir = path.join(packagePath, 'labels');
    await mkdir(labelsDir);
    const filePath = path.join(labelsDir, 'CustomLabels.labels-meta.xml');
    await writeFile(
      filePath,
      '<CustomLabels><labels><fullName>First</fullName></labels><labels><fullName>Second</fullName></labels></CustomLabels>'
    );
    await writeFile(path.join(labelsDir, 'Other.labels-meta.xml'), '<CustomLabels/>');

    const components = await scanAdditionalMetadata(packagePath, [], () => false);
    expect(components.map(({ type, name, filePath: source }) => ({ type, name, source }))).to.deep.equal([
      { type: 'CustomLabels', name: 'CustomLabels', source: filePath },
    ]);
    expect(await scanAdditionalMetadata(packagePath, [], (candidate) => candidate === filePath)).to.deep.equal([]);
  });

  it('discovers Data Kit source formats and preserves the parent dependency', async () => {
    const projectRoot = await mkdtemp(path.join(os.tmpdir(), 'additional-metadata-data-kit-'));
    tempDirectories.push(projectRoot);
    const packagePath = path.join(projectRoot, 'force-app', 'main', 'default');
    const definitionDir = path.join(packagePath, 'dataPackageKitDefinitions');
    const objectDir = path.join(packagePath, 'DataPackageKitObjects');
    const sourceObjectDir = path.join(packagePath, 'dataSourceObjects');
    await Promise.all([
      mkdir(definitionDir, { recursive: true }),
      mkdir(objectDir, { recursive: true }),
      mkdir(sourceObjectDir, { recursive: true }),
    ]);

    await Promise.all([
      writeFile(
        path.join(definitionDir, 'Store_Kit.dataPackageKitDefinition-meta.xml'),
        `<?xml version="1.0" encoding="UTF-8"?>
<DataPackageKitDefinition xmlns="http://soap.sforce.com/2006/04/metadata">
  <dataKitSource>LOCAL</dataKitSource>
  <dataKitType>SANDBOX</dataKitType>
  <dataSpaceDefinitionDevName>default</dataSpaceDefinitionDevName>
  <deploymentOrder>{&quot;isAutoSequence&quot;:true,&quot;sequence&quot;:[]}</deploymentOrder>
  <developerName>Store_Kit</developerName>
  <isDeployed>false</isDeployed>
  <isEnabled>false</isEnabled>
  <masterLabel>Store Kit</masterLabel>
  <versionNumber>2.0</versionNumber>
</DataPackageKitDefinition>`
      ),
      writeFile(
        path.join(objectDir, 'Store_Kit_123.DataPackageKitObject-meta.xml'),
        `<?xml version="1.0" encoding="UTF-8"?>
<DataPackageKitObject xmlns="http://soap.sforce.com/2006/04/metadata">
  <masterLabel>Store Kit</masterLabel>
  <parentDataPackageKitDefinitionName>Store_Kit</parentDataPackageKitDefinitionName>
  <referenceObjectName>Store__dlm</referenceObjectName>
  <referenceObjectType>MktDataModelObject</referenceObjectType>
</DataPackageKitObject>`
      ),
      writeFile(
        path.join(sourceObjectDir, 'Knowledge_Home.dataSourceObject-meta.xml'),
        `<?xml version="1.0" encoding="UTF-8"?>
<DataSourceObject xmlns="http://soap.sforce.com/2006/04/metadata">
  <dataSource>Salesforce_Home</dataSource>
  <externalRecordIdentifier>Knowledge__kav</externalRecordIdentifier>
  <masterLabel>Knowledge__kav</masterLabel>
  <storageType>LOCAL</storageType>
  <templateVersion>1</templateVersion>
</DataSourceObject>`
      ),
    ]);

    const errors: string[] = [];
    const components = await scanAdditionalMetadata(packagePath, errors, () => false);
    const componentIds = components.map((component) => `${component.type}:${component.name}`);
    const kitObject = components.find((component) => component.type === 'DataPackageKitObject');

    expect(componentIds).to.include.members([
      'DataSourceObject:Knowledge_Home',
      'DataPackageKitDefinition:Store_Kit',
      'DataPackageKitObject:Store_Kit_123',
    ]);
    expect([...kitObject!.dependencies]).to.deep.equal(['DataPackageKitDefinition:Store_Kit']);
    expect(kitObject!.dependencyDetails).to.deep.equal([
      {
        nodeId: 'DataPackageKitDefinition:Store_Kit',
        kind: 'hard',
        source: 'parser',
        reason: 'DataPackageKitObject parentDataPackageKitDefinitionName identifies its parent Data Kit.',
      },
    ]);
    expect(errors).to.deep.equal([]);
  });

  it('respects ignored Data Kit files', async () => {
    const packagePath = await mkdtemp(path.join(os.tmpdir(), 'additional-metadata-data-kit-ignore-'));
    tempDirectories.push(packagePath);
    const objectDir = path.join(packagePath, 'DataPackageKitObjects');
    await mkdir(objectDir, { recursive: true });
    const filePath = path.join(objectDir, 'Ignored.DataPackageKitObject-meta.xml');
    await writeFile(
      filePath,
      '<DataPackageKitObject><parentDataPackageKitDefinitionName>Ignored</parentDataPackageKitDefinitionName></DataPackageKitObject>'
    );

    const components = await scanAdditionalMetadata(packagePath, [], (candidate) => candidate === filePath);

    expect(components).to.deep.equal([]);
  });
});
