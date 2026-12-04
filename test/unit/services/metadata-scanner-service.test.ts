import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect } from 'chai';
import { describe, it, afterEach } from 'mocha';
import { MetadataScannerService } from '../../../src/services/metadata-scanner-service.js';
import { WaveBuilder } from '../../../src/waves/wave-builder.js';

describe('MetadataScannerService', () => {
  const tempDirectories: string[] = [];

  it('keeps locally defined report columns as deployment edges and does not bind ignored fields', async () => {
    const root = await createProjectFixture();
    const base = path.join(root, 'force-app', 'main', 'default');
    await mkdir(path.join(base, 'objects', 'User', 'fields'), { recursive: true });
    await mkdir(path.join(base, 'reportTypes'), { recursive: true });
    await writeFile(
      path.join(base, 'objects', 'User', 'fields', 'UserSubtype.field-meta.xml'),
      '<CustomField><fullName>UserSubtype</fullName><type>Text</type></CustomField>'
    );
    await writeFile(
      path.join(base, 'reportTypes', 'Users.reportType-meta.xml'),
      '<ReportType><baseObject>User</baseObject><sections><columns><table>User</table><field>UserSubtype</field></columns></sections></ReportType>'
    );
    const first = await new MetadataScannerService().scan({ sourcePath: root });
    expect([...first.components.find((component) => component.type === 'ReportType')!.dependencies]).to.include(
      'CustomField:User.UserSubtype'
    );
    await writeFile(path.join(root, '.forceignore'), '**/UserSubtype.field-meta.xml\n');
    const second = await new MetadataScannerService().scan({ sourcePath: root });
    const dependencies = [...second.components.find((component) => component.type === 'ReportType')!.dependencies];
    expect(dependencies).to.include('ReportTypeColumn:Users:User:UserSubtype');
    expect(dependencies).not.to.include('CustomField:User.UserSubtype');
  });

  it('preserves Apex classes in another package ahead of target object names', async () => {
    const projectRoot = await createProjectFixture();
    await writeFile(
      path.join(projectRoot, 'sfdx-project.json'),
      JSON.stringify({
        sourceApiVersion: '67.0',
        packageDirectories: [{ path: 'force-app', default: true }, { path: 'shared' }],
      })
    );
    const local = path.join(projectRoot, 'force-app', 'main', 'default', 'classes');
    const shared = path.join(projectRoot, 'shared', 'main', 'default', 'classes', 'domain');
    await mkdir(local, { recursive: true });
    await mkdir(shared, { recursive: true });
    await writeFile(path.join(local, 'Caller.cls'), 'public class Caller { Organization organization; }');
    await writeFile(path.join(shared, 'Organization.cls'), 'public class Organization {}');
    const result = await new MetadataScannerService().scan({
      sourcePath: projectRoot,
      loadSchemaObjectNames: async () => new Set(['Organization']),
    });
    expect(result.dependencyResult.graph.get('ApexClass:Caller')).to.include('ApexClass:Organization');
    expect(result.dependencyResult.graph.get('ApexClass:Caller')).not.to.include('CustomObject:Organization');
  });

  it('loads schema names per scan and preserves unresolved references if loading fails', async () => {
    const projectRoot = await createProjectFixture();
    const dir = path.join(projectRoot, 'force-app', 'main', 'default', 'classes');
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'JobReader.cls'), 'public class JobReader { AsyncApexJob job; }');
    const scanner = new MetadataScannerService();
    const first = await scanner.scan({
      sourcePath: projectRoot,
      loadSchemaObjectNames: async (apiVersion) => {
        expect(apiVersion).to.match(/^\d+\.0$/);
        return new Set(['AsyncApexJob']);
      },
    });
    expect(first.dependencyResult.graph.get('ApexClass:JobReader')).to.include('CustomObject:AsyncApexJob');
    const second = await scanner.scan({
      sourcePath: projectRoot,
      loadSchemaObjectNames: async () => {
        throw new Error('offline');
      },
    });
    expect(second.dependencyResult.graph.get('ApexClass:JobReader')).to.include('ApexClass:AsyncApexJob');
    expect(second.warnings).to.include('Target schema catalog unavailable; Apex type references remain unresolved.');
  });

  it('scans business processes and orders them before their record types', async () => {
    const projectRoot = await createProjectFixture();
    const objectDir = path.join(projectRoot, 'force-app', 'main', 'default', 'objects', 'Case');
    await mkdir(path.join(objectDir, 'businessProcesses'), { recursive: true });
    await mkdir(path.join(objectDir, 'recordTypes'), { recursive: true });
    await writeFile(path.join(objectDir, 'Case.object-meta.xml'), '<CustomObject><label>Case</label></CustomObject>');
    const processPath = path.join(objectDir, 'businessProcesses', 'External Support.businessProcess-meta.xml');
    await writeFile(
      processPath,
      '<BusinessProcess><fullName>External Support</fullName><isActive>true</isActive></BusinessProcess>'
    );
    await writeFile(
      path.join(objectDir, 'recordTypes', 'External.recordType-meta.xml'),
      '<RecordType><fullName>External</fullName><businessProcess>External Support</businessProcess></RecordType>'
    );
    const result = await new MetadataScannerService().scan({ sourcePath: projectRoot });
    const node = 'BusinessProcess:Case.External Support';
    const component = result.dependencyResult.components.get(node);
    expect(component?.filePath).to.equal(processPath);
    expect([...component!.dependencies]).to.have.members(['CustomObject:Case']);
    expect(result.dependencyResult.graph.get('RecordType:Case.External')).to.include(node);
    const plan = new WaveBuilder({ dependencyEdges: result.dependencyResult.edges }).generateWaves(
      result.dependencyResult.graph
    );
    const processWave = plan.waves.find((wave) => wave.components.includes(node))?.number;
    const recordWave = plan.waves.find((wave) => wave.components.includes('RecordType:Case.External'))?.number;
    expect(processWave).to.be.a('number');
    expect(recordWave).to.be.greaterThan(processWave!);
  });

  it('reports invalid business processes while honoring forceignore', async () => {
    const projectRoot = await createProjectFixture();
    const dir = path.join(projectRoot, 'force-app', 'main', 'default', 'objects', 'Case', 'businessProcesses');
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(projectRoot, '.forceignore'), '**/Ignored.businessProcess-meta.xml\n');
    await writeFile(path.join(dir, 'Ignored.businessProcess-meta.xml'), '<invalid');
    await writeFile(path.join(dir, 'Broken.businessProcess-meta.xml'), '<invalid');
    await writeFile(
      path.join(dir, 'Mismatch.businessProcess-meta.xml'),
      '<BusinessProcess><fullName>Other</fullName></BusinessProcess>'
    );
    const result = await new MetadataScannerService().scan({ sourcePath: projectRoot });
    expect(result.components.filter((component) => component.type === 'BusinessProcess')).to.be.empty;
    expect(result.errors).to.have.lengthOf(2);
  });

  it('scans flat CMDT records with canonical type prerequisites and dynamic query dependencies', async () => {
    const projectRoot = await createProjectFixture();
    const baseDir = path.join(projectRoot, 'force-app', 'main', 'default');
    await mkdir(path.join(baseDir, 'customMetadata'), { recursive: true });
    await mkdir(path.join(baseDir, 'objects', 'Routing__mdt'), { recursive: true });
    await writeFile(
      path.join(baseDir, 'objects', 'Routing__mdt', 'Routing__mdt.object-meta.xml'),
      '<CustomObject><label>Routing</label></CustomObject>'
    );
    const recordPath = path.join(baseDir, 'customMetadata', 'Routing.Default.md-meta.xml');
    await writeFile(
      recordPath,
      '<CustomMetadata><label>Default</label><values><field>Query__c</field><value>SELECT External_Id__c FROM Account</value></values></CustomMetadata>'
    );
    await writeFile(
      path.join(baseDir, 'customMetadata', 'pkg__Routing.pkg__Default.md-meta.xml'),
      '<CustomMetadata><label>Packaged</label></CustomMetadata>'
    );
    const result = await new MetadataScannerService().scan({ sourcePath: projectRoot });
    const record = result.components.find((component) => component.name === 'Routing.Default');
    expect(record?.type).to.equal('CustomMetadataRecord');
    expect(record?.filePath).to.equal(recordPath);
    expect([...record!.dependencies]).to.include.members([
      'CustomObject:Routing__mdt',
      'CustomField:Account.External_Id__c',
    ]);
    expect(result.dependencyResult.components.has('CustomMetadataRecord:Routing.Default')).to.equal(true);
    expect(result.dependencyResult.graph.get('CustomMetadataRecord:Routing.Default')).to.include(
      'CustomObject:Routing__mdt'
    );
    const packaged = result.components.find((component) => component.name === 'pkg__Routing.pkg__Default');
    expect([...packaged!.dependencies]).to.include('CustomObject:pkg__Routing__mdt');
  });

  it('honors forceignore for flat CMDT files', async () => {
    const projectRoot = await createProjectFixture();
    const dir = path.join(projectRoot, 'force-app', 'main', 'default', 'customMetadata');
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(projectRoot, '.forceignore'), '**/Routing.Ignored.md-meta.xml\n');
    await writeFile(path.join(dir, 'Routing.Ignored.md-meta.xml'), '<not-valid');
    await writeFile(path.join(dir, 'Routing.Kept.md-meta.xml'), '<CustomMetadata><label>Kept</label></CustomMetadata>');
    const result = await new MetadataScannerService().scan({ sourcePath: projectRoot });
    expect(
      result.components
        .filter((component) => component.type === 'CustomMetadataRecord')
        .map((component) => component.name)
    ).to.deep.equal(['Routing.Kept']);
    expect(result.errors).to.deep.equal([]);
  });

  it('reports malformed flat CMDT XML and unexpected roots instead of silently omitting them', async () => {
    const projectRoot = await createProjectFixture();
    const dir = path.join(projectRoot, 'force-app', 'main', 'default', 'customMetadata');
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'Routing.Broken.md-meta.xml'), '<CustomMetadata><label>Broken</CustomMetadata>');
    await writeFile(path.join(dir, 'Routing.Wrong.md-meta.xml'), '<CustomObject><label>Wrong</label></CustomObject>');
    const result = await new MetadataScannerService().scan({ sourcePath: projectRoot });
    expect(result.components.filter((component) => component.type === 'CustomMetadataRecord')).to.deep.equal([]);
    expect(result.errors).to.have.lengthOf(2);
  });

  it('scans local CustomField files with canonical identity and preserves missing field references', async () => {
    const projectRoot = await createProjectFixture();
    const objectDir = path.join(projectRoot, 'force-app', 'main', 'default', 'objects', 'Account');
    const fieldsDir = path.join(objectDir, 'fields');
    await mkdir(fieldsDir, { recursive: true });
    await writeFile(
      path.join(objectDir, 'Account.object-meta.xml'),
      '<CustomObject><label>Account</label></CustomObject>'
    );
    await writeFile(
      path.join(fieldsDir, 'Local__c.field-meta.xml'),
      '<CustomField><fullName>Local__c</fullName><type>Text</type></CustomField>'
    );
    await writeFile(
      path.join(projectRoot, 'force-app', 'main', 'default', 'classes', 'AccountQuery.cls'),
      "public class AccountQuery { public void run() { Database.query('SELECT Local__c FROM Account'); } }"
    );
    const result = await new MetadataScannerService().scan({ sourcePath: projectRoot });
    const field = result.dependencyResult.components.get('CustomField:Account.Local__c');

    expect(field?.filePath).to.equal(path.join(fieldsDir, 'Local__c.field-meta.xml'));
    expect(result.dependencyResult.graph.get('CustomField:Account.Local__c')).to.deep.equal(
      new Set(['CustomObject:Account'])
    );
    expect(result.dependencyResult.components.has('CustomField:Account.Missing__c')).to.equal(false);
    expect(result.dependencyResult.graph.get('ApexClass:AccountQuery')).to.include('CustomField:Account.Local__c');
    const plan = new WaveBuilder({ dependencyEdges: result.dependencyResult.edges }).generateWaves(
      result.dependencyResult.graph
    );
    const objectWave = plan.waves.find((wave) => wave.components.includes('CustomObject:Account'))?.number ?? 0;
    const fieldWave = plan.waves.find((wave) => wave.components.includes('CustomField:Account.Local__c'))?.number ?? 0;
    const classWave = plan.waves.find((wave) => wave.components.includes('ApexClass:AccountQuery'))?.number ?? 0;
    expect(fieldWave).to.be.greaterThan(objectWave);
    expect(classWave).to.be.greaterThan(fieldWave);
  });

  it('scans a field on a standard object without inventing a local CustomObject', async () => {
    const projectRoot = await createProjectFixture();
    const fieldsDir = path.join(projectRoot, 'force-app', 'main', 'default', 'objects', 'Account', 'fields');
    await mkdir(fieldsDir, { recursive: true });
    await writeFile(
      path.join(fieldsDir, 'Local__c.field-meta.xml'),
      '<CustomField><fullName>Local__c</fullName></CustomField>'
    );

    const result = await new MetadataScannerService().scan({ sourcePath: projectRoot });

    expect(result.dependencyResult.components.has('CustomField:Account.Local__c')).to.equal(true);
    expect(result.dependencyResult.components.has('CustomObject:Account')).to.equal(false);
    expect(result.dependencyResult.graph.get('CustomField:Account.Local__c')).to.deep.equal(new Set());
  });

  it('honors .forceignore for field files', async () => {
    const projectRoot = await createProjectFixture();
    const fieldsDir = path.join(projectRoot, 'force-app', 'main', 'default', 'objects', 'Account', 'fields');
    await mkdir(fieldsDir, { recursive: true });
    await writeFile(path.join(projectRoot, '.forceignore'), '**/fields/Excluded__c.field-meta.xml\n');
    await writeFile(
      path.join(fieldsDir, 'Excluded__c.field-meta.xml'),
      '<CustomField><fullName>Excluded__c</fullName></CustomField>'
    );

    const result = await new MetadataScannerService().scan({ sourcePath: projectRoot });

    expect(result.dependencyResult.components.has('CustomField:Account.Excluded__c')).to.equal(false);
  });

  it('does not depend on an object excluded by .forceignore', async () => {
    const projectRoot = await createProjectFixture();
    const objectDir = path.join(projectRoot, 'force-app', 'main', 'default', 'objects', 'Account');
    const fieldsDir = path.join(objectDir, 'fields');
    await mkdir(fieldsDir, { recursive: true });
    await writeFile(path.join(projectRoot, '.forceignore'), '**/Account.object-meta.xml\n');
    await writeFile(
      path.join(objectDir, 'Account.object-meta.xml'),
      '<CustomObject><label>Account</label></CustomObject>'
    );
    await writeFile(
      path.join(fieldsDir, 'Local__c.field-meta.xml'),
      '<CustomField><fullName>Local__c</fullName></CustomField>'
    );

    const result = await new MetadataScannerService().scan({ sourcePath: projectRoot });

    expect(result.dependencyResult.components.has('CustomObject:Account')).to.equal(false);
    expect(result.dependencyResult.graph.get('CustomField:Account.Local__c')).to.deep.equal(new Set());
  });

  it('rejects a CustomField whose XML identity differs from its file name', async () => {
    const projectRoot = await createProjectFixture();
    const fieldsDir = path.join(projectRoot, 'force-app', 'main', 'default', 'objects', 'Account', 'fields');
    await mkdir(fieldsDir, { recursive: true });
    await writeFile(
      path.join(fieldsDir, 'Expected__c.field-meta.xml'),
      '<CustomField><fullName>Wrong__c</fullName></CustomField>'
    );
    const result = await new MetadataScannerService().scan({ sourcePath: projectRoot });

    expect(result.errors.some((error) => error.includes('CustomField fullName does not match file name'))).to.equal(
      true
    );
    expect(result.dependencyResult.components.has('CustomField:Account.Expected__c')).to.equal(false);
  });

  it('reports invalid CustomField XML without adding a node', async () => {
    const projectRoot = await createProjectFixture();
    const fieldsDir = path.join(projectRoot, 'force-app', 'main', 'default', 'objects', 'Account', 'fields');
    await mkdir(fieldsDir, { recursive: true });
    await writeFile(path.join(fieldsDir, 'Broken__c.field-meta.xml'), '<CustomField><fullName>Broken__c</CustomField>');

    const result = await new MetadataScannerService().scan({ sourcePath: projectRoot });

    expect(result.errors.some((error) => error.includes('Invalid XML'))).to.equal(true);
    expect(result.dependencyResult.components.has('CustomField:Account.Broken__c')).to.equal(false);
  });

  it('co-deploys object activation and its FlexiPage without removing the reference', async () => {
    const projectRoot = await createProjectFixture();
    const baseDir = path.join(projectRoot, 'force-app', 'main', 'default');
    const objectDir = path.join(baseDir, 'objects', 'Invoice__c');
    const pagesDir = path.join(baseDir, 'flexipages');
    await mkdir(objectDir, { recursive: true });
    await mkdir(pagesDir, { recursive: true });
    await writeFile(
      path.join(objectDir, 'Invoice__c.object-meta.xml'),
      `<CustomObject>
      <actionOverrides><actionName>View</actionName><content>Invoice_Page</content><type>Flexipage</type></actionOverrides>
      <label>Invoice</label><pluralLabel>Invoices</pluralLabel>
    </CustomObject>`
    );
    await writeFile(
      path.join(pagesDir, 'Invoice_Page.flexipage-meta.xml'),
      `<FlexiPage>
      <masterLabel>Invoice Page</masterLabel><sobjectType>Invoice__c</sobjectType><type>RecordPage</type>
    </FlexiPage>`
    );

    const result = await new MetadataScannerService().scan({ sourcePath: projectRoot });
    expect(result.dependencyResult.components.has('FlexiPage:Invoice_Page')).to.equal(true);
    expect(result.dependencyResult.graph.get('CustomObject:Invoice__c')).to.include('FlexiPage:Invoice_Page');
    const plan = new WaveBuilder({ dependencyEdges: result.dependencyResult.edges }).generateWaves(
      result.dependencyResult.graph
    );
    expect(plan.unplacedComponents).to.be.empty;
    expect(plan.waves[0].components).to.have.members(['CustomObject:Invoice__c', 'FlexiPage:Invoice_Page']);
  });

  async function createProjectFixture(): Promise<string> {
    const projectRoot = await mkdtemp(path.join(os.tmpdir(), 'metadata-scanner-service-'));
    tempDirectories.push(projectRoot);

    await writeFile(
      path.join(projectRoot, 'sfdx-project.json'),
      JSON.stringify(
        {
          packageDirectories: [{ path: 'force-app', default: true }],
          sourceApiVersion: '61.0',
        },
        null,
        2
      )
    );

    await mkdir(path.join(projectRoot, 'force-app', 'main', 'default', 'classes'), { recursive: true });
    await mkdir(path.join(projectRoot, 'force-app', 'main', 'default', 'lwc', 'accountCard'), { recursive: true });

    await writeFile(
      path.join(projectRoot, 'force-app', 'main', 'default', 'classes', 'AccountService.cls'),
      `public with sharing class AccountService {
  public static String loadName() {
    return 'Acme';
  }
}`
    );

    await writeFile(
      path.join(projectRoot, 'force-app', 'main', 'default', 'lwc', 'accountCard', 'accountCard.js'),
      `import { LightningElement } from 'lwc';
import loadName from '@salesforce/apex/AccountService.loadName';

export default class AccountCard extends LightningElement {
  connectedCallback() {
    void loadName();
  }
}`
    );

    await writeFile(
      path.join(projectRoot, 'force-app', 'main', 'default', 'lwc', 'accountCard', 'accountCard.js-meta.xml'),
      `<?xml version="1.0" encoding="UTF-8"?>
<LightningComponentBundle xmlns="http://soap.sforce.com/2006/04/metadata">
  <apiVersion>61.0</apiVersion>
  <isExposed>true</isExposed>
  <targets>
    <target>lightning__RecordPage</target>
  </targets>
</LightningComponentBundle>`
    );

    return projectRoot;
  }

  async function createSecurityMetadataFixture(): Promise<string> {
    const projectRoot = await mkdtemp(path.join(os.tmpdir(), 'metadata-scanner-security-'));
    tempDirectories.push(projectRoot);

    await writeFile(
      path.join(projectRoot, 'sfdx-project.json'),
      JSON.stringify(
        {
          packageDirectories: [{ path: 'force-app', default: true }],
          sourceApiVersion: '61.0',
        },
        null,
        2
      )
    );

    const profileDir = path.join(projectRoot, 'force-app', 'main', 'default', 'profiles');
    const permissionSetDir = path.join(projectRoot, 'force-app', 'main', 'default', 'permissionsets');
    await mkdir(profileDir, { recursive: true });
    await mkdir(permissionSetDir, { recursive: true });

    await writeFile(
      path.join(profileDir, 'Admin.profile-meta.xml'),
      `<?xml version="1.0" encoding="UTF-8"?>
<Profile xmlns="http://soap.sforce.com/2006/04/metadata">
  <custom>true</custom>
  <classAccesses>
    <apexClass>AccountService</apexClass>
    <enabled>true</enabled>
  </classAccesses>
  <layoutAssignments>
    <layout>Account-Account Layout</layout>
  </layoutAssignments>
  <pageAccesses>
    <apexPage>AccountConsole</apexPage>
    <enabled>true</enabled>
  </pageAccesses>
  <applicationVisibilities>
    <application>Sales</application>
    <default>false</default>
    <visible>true</visible>
  </applicationVisibilities>
  <tabVisibilities>
    <tab>standard-Account</tab>
    <visibility>DefaultOn</visibility>
  </tabVisibilities>
</Profile>`
    );

    await writeFile(
      path.join(permissionSetDir, 'Sales.permissionset-meta.xml'),
      `<?xml version="1.0" encoding="UTF-8"?>
<PermissionSet xmlns="http://soap.sforce.com/2006/04/metadata">
  <label>Sales</label>
  <classAccesses>
    <apexClass>AccountService</apexClass>
    <enabled>true</enabled>
  </classAccesses>
  <pageAccesses>
    <apexPage>AccountConsole</apexPage>
    <enabled>true</enabled>
  </pageAccesses>
  <applicationVisibilities>
    <application>Sales</application>
    <default>false</default>
    <visible>true</visible>
  </applicationVisibilities>
  <tabSettings>
    <tab>standard-Account</tab>
    <visibility>Visible</visibility>
  </tabSettings>
</PermissionSet>`
    );

    return projectRoot;
  }

  async function createDependencyRichFixture(): Promise<string> {
    const projectRoot = await mkdtemp(path.join(os.tmpdir(), 'metadata-scanner-rich-'));
    tempDirectories.push(projectRoot);

    await writeFile(
      path.join(projectRoot, 'sfdx-project.json'),
      JSON.stringify(
        {
          packageDirectories: [{ path: 'force-app', default: true }],
          sourceApiVersion: '61.0',
        },
        null,
        2
      )
    );

    const baseDir = path.join(projectRoot, 'force-app', 'main', 'default');
    await Promise.all([
      mkdir(path.join(baseDir, 'customMetadata', 'Order_Config__mdt'), { recursive: true }),
      mkdir(path.join(baseDir, 'email'), { recursive: true }),
      mkdir(path.join(baseDir, 'layouts'), { recursive: true }),
      mkdir(path.join(baseDir, 'flexipages'), { recursive: true }),
      mkdir(path.join(baseDir, 'bots'), { recursive: true }),
      mkdir(path.join(baseDir, 'pages'), { recursive: true }),
    ]);

    await writeFile(
      path.join(baseDir, 'customMetadata', 'Order_Config__mdt', 'Order_Config__mdt.md-meta.xml'),
      `<?xml version="1.0" encoding="UTF-8"?>
<CustomMetadata xmlns="http://soap.sforce.com/2006/04/metadata">
  <label>Order Config</label>
  <pluralLabel>Order Configs</pluralLabel>
  <fields>
    <fullName>Related_Order__c</fullName>
    <label>Related Order</label>
    <type>MetadataRelationship</type>
    <referenceTo>Order__c</referenceTo>
  </fields>
</CustomMetadata>`
    );

    await writeFile(
      path.join(baseDir, 'customMetadata', 'Order_Config__mdt', 'Order_Config__mdt.Default.md'),
      `<?xml version="1.0" encoding="UTF-8"?>
<CustomMetadata xmlns="http://soap.sforce.com/2006/04/metadata">
  <label>Default</label>
  <values>
    <field>Related_Order__c</field>
    <value xsi:type="xsd:string" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">Order__c.Default</value>
  </values>
</CustomMetadata>`
    );

    await writeFile(
      path.join(baseDir, 'email', 'CaseUpdate.email'),
      `<messaging:emailTemplate subject="Update {!Case.CaseNumber}" recipientType="Contact" relatedToType="Case">
  Hello {!recipient.Name}, {!relatedTo.Subject}
</messaging:emailTemplate>`
    );

    await writeFile(
      path.join(baseDir, 'email', 'CaseUpdate.email-meta.xml'),
      `<?xml version="1.0" encoding="UTF-8"?>
<EmailTemplate xmlns="http://soap.sforce.com/2006/04/metadata">
  <available>true</available>
  <encodingKey>UTF-8</encodingKey>
  <name>CaseUpdate</name>
  <style>none</style>
  <type>visualforce</type>
  <visualforcePage>CaseEmailPage</visualforcePage>
</EmailTemplate>`
    );

    await writeFile(
      path.join(baseDir, 'layouts', 'Account-Console Layout.layout-meta.xml'),
      `<?xml version="1.0" encoding="UTF-8"?>
<Layout xmlns="http://soap.sforce.com/2006/04/metadata">
  <layoutSections>
    <layoutColumns>
      <layoutItems>
        <field>Name</field>
      </layoutItems>
      <layoutItems>
        <page>AccountDashboard</page>
      </layoutItems>
    </layoutColumns>
  </layoutSections>
  <platformActionList>
    <platformActionListItems>
      <actionName>SendEmail</actionName>
      <actionType>QuickAction</actionType>
    </platformActionListItems>
    <platformActionListItems>
      <actionName>HelpLink</actionName>
      <actionType>ActionLink</actionType>
    </platformActionListItems>
  </platformActionList>
  <relatedContent>
    <relatedContentItems>
      <layoutItem>
        <field>Contact.Email</field>
      </layoutItem>
    </relatedContentItems>
  </relatedContent>
</Layout>`
    );

    await writeFile(
      path.join(baseDir, 'flexipages', 'Account_Record_Page.flexipage-meta.xml'),
      `<?xml version="1.0" encoding="UTF-8"?>
<FlexiPage xmlns="http://soap.sforce.com/2006/04/metadata">
  <masterLabel>Account Record Page</masterLabel>
  <sobjectType>Account</sobjectType>
  <type>RecordPage</type>
  <flexiPageRegions>
    <name>main</name>
    <type>Region</type>
    <itemInstances>
      <componentInstance>
        <componentName>c:accountSummary</componentName>
        <visibilityRule>
          <criteria>
            <leftValue>{!Record.RecordType.DeveloperName}</leftValue>
            <operator>EQUAL</operator>
            <rightValue>Enterprise</rightValue>
          </criteria>
        </visibilityRule>
      </componentInstance>
    </itemInstances>
    <itemInstances>
      <componentInstance>
        <componentName>c:AccountChart</componentName>
      </componentInstance>
    </itemInstances>
  </flexiPageRegions>
  <quickActionList>
    <quickActionListItems>
      <quickActionName>SendEmail</quickActionName>
    </quickActionListItems>
  </quickActionList>
</FlexiPage>`
    );

    await writeFile(
      path.join(baseDir, 'bots', 'Support_Bot.bot-meta.xml'),
      `<?xml version="1.0" encoding="UTF-8"?>
<Bot xmlns="http://soap.sforce.com/2006/04/metadata">
  <label>Support Bot</label>
  <botVersions>
    <botDialogs>
      <developerName>MainDialog</developerName>
      <label>Main Dialog</label>
      <botSteps>
        <type>Action</type>
        <botInvocation>
          <invocationActionName>Case_Assignment_Flow</invocationActionName>
          <invocationActionType>flow</invocationActionType>
        </botInvocation>
      </botSteps>
      <botSteps>
        <type>Action</type>
        <botInvocation>
          <invocationActionName>BotActionHandler</invocationActionName>
          <invocationActionType>apex</invocationActionType>
        </botInvocation>
      </botSteps>
      <botSteps>
        <type>Action</type>
        <botInvocation>
          <invocationActionName>CaseSummary</invocationActionName>
          <invocationActionType>prompt</invocationActionType>
        </botInvocation>
      </botSteps>
      <botSteps>
        <type>Action</type>
        <conversationRecordLookup>
          <SObjectType>Case</SObjectType>
        </conversationRecordLookup>
      </botSteps>
    </botDialogs>
  </botVersions>
</Bot>`
    );

    await writeFile(
      path.join(baseDir, 'pages', 'AccountConsole.page'),
      `<apex:page controller="AccountController" extensions="AccountExtension" standardController="Account">
  <c:ReusablePanel />
</apex:page>`
    );

    return projectRoot;
  }

  async function createAgentforceFixture(): Promise<string> {
    const projectRoot = await mkdtemp(path.join(os.tmpdir(), 'metadata-scanner-agentforce-'));
    tempDirectories.push(projectRoot);

    await writeFile(
      path.join(projectRoot, 'sfdx-project.json'),
      JSON.stringify(
        {
          packageDirectories: [{ path: 'force-app', default: true }],
          sourceApiVersion: '66.0',
        },
        null,
        2
      )
    );

    const agentDir = path.join(
      projectRoot,
      'force-app',
      'main',
      'default',
      'aiAuthoringBundles',
      'PHP_Pacific_Haven_Agent'
    );
    await mkdir(agentDir, { recursive: true });
    await writeFile(
      path.join(agentDir, 'PHP_Pacific_Haven_Agent.agent'),
      'agentType: customer\ntarget: flow://Resolve_Case\ntarget: apex://AgentAction\ntarget: prompt://CaseSummary'
    );

    return projectRoot;
  }

  async function createEmployeeCopilotFixture(): Promise<string> {
    const projectRoot = await mkdtemp(path.join(os.tmpdir(), 'metadata-scanner-copilot-'));
    tempDirectories.push(projectRoot);

    await writeFile(
      path.join(projectRoot, 'sfdx-project.json'),
      JSON.stringify(
        {
          packageDirectories: [{ path: 'force-app', default: true }],
          sourceApiVersion: '66.0',
        },
        null,
        2
      )
    );

    const baseDir = path.join(projectRoot, 'force-app', 'main', 'default');
    await Promise.all([
      mkdir(path.join(baseDir, 'genAiPlannerBundles', 'PHP_Ops_Copilot_Agent'), { recursive: true }),
      mkdir(path.join(baseDir, 'aiAuthoringBundles', 'PHP_Pacific_Haven_Agent'), { recursive: true }),
      mkdir(path.join(baseDir, 'genAiPlannerBundles', 'PHP_Pacific_Haven_Agent'), { recursive: true }),
    ]);

    await writeFile(
      path.join(baseDir, 'genAiPlannerBundles', 'PHP_Ops_Copilot_Agent', 'planner.json'),
      JSON.stringify(
        {
          plannerType: 'AiCopilot__ReAct',
          flowName: 'Resolve_Case',
          apexClass: 'CopilotActionHandler',
          promptTemplate: 'SummarizeCase',
        },
        null,
        2
      )
    );
    await writeFile(
      path.join(baseDir, 'aiAuthoringBundles', 'PHP_Pacific_Haven_Agent', 'PHP_Pacific_Haven_Agent.agent'),
      'agentType: customer'
    );
    await writeFile(
      path.join(baseDir, 'genAiPlannerBundles', 'PHP_Pacific_Haven_Agent', 'planner.json'),
      JSON.stringify({ plannerType: 'generated' }, null, 2)
    );

    return projectRoot;
  }
  async function createExpandedMetadataFixture(): Promise<string> {
    const projectRoot = await mkdtemp(path.join(os.tmpdir(), 'metadata-scanner-expanded-'));
    tempDirectories.push(projectRoot);

    await writeFile(
      path.join(projectRoot, 'sfdx-project.json'),
      JSON.stringify(
        {
          packageDirectories: [{ path: 'force-app', default: true }],
          sourceApiVersion: '66.0',
        },
        null,
        2
      )
    );

    const baseDir = path.join(projectRoot, 'force-app', 'main', 'default');
    await Promise.all([
      mkdir(path.join(baseDir, 'standardValueSets'), { recursive: true }),
      mkdir(path.join(baseDir, 'queues'), { recursive: true }),
      mkdir(path.join(baseDir, 'brandingSets'), { recursive: true }),
      mkdir(path.join(baseDir, 'sites'), { recursive: true }),
      mkdir(path.join(baseDir, 'networks'), { recursive: true }),
      mkdir(path.join(baseDir, 'EmbeddedServiceConfig'), { recursive: true }),
      mkdir(path.join(baseDir, 'digitalExperiences', 'site', 'Pacific_Haven'), { recursive: true }),
      mkdir(path.join(baseDir, 'aiAuthoringBundles', 'PHP_Pacific_Haven_Agent'), { recursive: true }),
    ]);

    await writeFile(
      path.join(baseDir, 'standardValueSets', 'Lead.Status.standardValueSet-meta.xml'),
      '<StandardValueSet xmlns="http://soap.sforce.com/2006/04/metadata" />'
    );
    await writeFile(
      path.join(baseDir, 'queues', 'Case_Support.queue-meta.xml'),
      '<Queue xmlns="http://soap.sforce.com/2006/04/metadata" />'
    );
    await writeFile(
      path.join(baseDir, 'brandingSets', 'Pacific_Haven.brandingSet-meta.xml'),
      '<BrandingSet xmlns="http://soap.sforce.com/2006/04/metadata" />'
    );
    await writeFile(
      path.join(baseDir, 'sites', 'Pacific_Haven.site-meta.xml'),
      '<CustomSite xmlns="http://soap.sforce.com/2006/04/metadata" />'
    );
    await writeFile(
      path.join(baseDir, 'networks', 'Pacific_Haven.network-meta.xml'),
      `<Network xmlns="http://soap.sforce.com/2006/04/metadata">
  <site>Pacific_Haven</site>
</Network>`
    );
    await writeFile(
      path.join(baseDir, 'EmbeddedServiceConfig', 'Pacific_Haven.embeddedServiceConfig-meta.xml'),
      `<EmbeddedServiceConfig xmlns="http://soap.sforce.com/2006/04/metadata">
  <brandingSet>Pacific_Haven</brandingSet>
  <site>Pacific_Haven</site>
  <aiAuthoringBundle>PHP_Pacific_Haven_Agent</aiAuthoringBundle>
</EmbeddedServiceConfig>`
    );
    await writeFile(
      path.join(baseDir, 'digitalExperiences', 'site', 'Pacific_Haven', 'Pacific_Haven.digitalExperience-meta.xml'),
      '<DigitalExperienceBundle><label>Pacific Haven</label></DigitalExperienceBundle>'
    );
    await writeFile(
      path.join(baseDir, 'aiAuthoringBundles', 'PHP_Pacific_Haven_Agent', 'PHP_Pacific_Haven_Agent.agent'),
      'agentType: customer'
    );

    return projectRoot;
  }

  afterEach(async () => {
    await Promise.all(
      tempDirectories.splice(0).map(async (tempDirectory) => rm(tempDirectory, { recursive: true, force: true }))
    );
  });

  it('scans registered file and directory metadata handlers', async () => {
    const projectRoot = await createProjectFixture();
    const scanner = new MetadataScannerService();

    const result = await scanner.scan({ sourcePath: projectRoot });

    const componentIds = result.components.map((component) => `${component.type}:${component.name}`);

    expect(componentIds).to.include.members(['ApexClass:AccountService', 'LightningComponentBundle:accountCard']);

    const lwcComponent = result.components.find(
      (component) => component.type === 'LightningComponentBundle' && component.name === 'accountCard'
    );

    expect(lwcComponent).to.exist;
    expect([...lwcComponent!.dependencies]).to.include('ApexClass:AccountService');
  });

  it('marks presentation and access dependencies as optional for security metadata', async () => {
    const projectRoot = await createSecurityMetadataFixture();
    const scanner = new MetadataScannerService();

    const result = await scanner.scan({ sourcePath: projectRoot });

    const profile = result.components.find((component) => component.type === 'Profile' && component.name === 'Admin');
    const permissionSet = result.components.find(
      (component) => component.type === 'PermissionSet' && component.name === 'Sales'
    );

    expect(profile).to.exist;
    expect(permissionSet).to.exist;
    expect([...(profile!.optionalDependencies ?? [])]).to.include.members([
      'Layout:Account-Account Layout',
      'VisualforcePage:AccountConsole',
      'LightningApp:Sales',
      'CustomTab:standard-Account',
    ]);
    expect([...(permissionSet!.optionalDependencies ?? [])]).to.include.members([
      'VisualforcePage:AccountConsole',
      'LightningApp:Sales',
      'CustomTab:standard-Account',
    ]);
    expect([...profile!.dependencies]).to.include('ApexClass:AccountService');
    expect([...permissionSet!.dependencies]).to.include('ApexClass:AccountService');
  });

  it('propagates rich parser dependencies into scanned metadata components', async () => {
    const projectRoot = await createDependencyRichFixture();
    const scanner = new MetadataScannerService();

    const result = await scanner.scan({ sourcePath: projectRoot });

    const customMetadata = result.components.find(
      (component) => component.type === 'CustomMetadata' && component.name === 'Order_Config__mdt'
    );
    const customMetadataRecord = result.components.find(
      (component) => component.type === 'CustomMetadataRecord' && component.name === 'Order_Config__mdt.Default'
    );
    const emailTemplate = result.components.find(
      (component) => component.type === 'EmailTemplate' && component.name === 'CaseUpdate'
    );
    const layout = result.components.find(
      (component) => component.type === 'Layout' && component.name === 'Account-Console Layout'
    );
    const flexipage = result.components.find(
      (component) => component.type === 'FlexiPage' && component.name === 'Account_Record_Page'
    );
    const bot = result.components.find((component) => component.type === 'Bot' && component.name === 'Support_Bot');
    const vfPage = result.components.find(
      (component) => component.type === 'VisualforcePage' && component.name === 'AccountConsole'
    );

    expect(customMetadata).to.exist;
    expect(customMetadataRecord).to.exist;
    expect(emailTemplate).to.exist;
    expect(layout).to.exist;
    expect(flexipage).to.exist;
    expect(bot).to.exist;
    expect(vfPage).to.exist;

    expect([...customMetadata!.dependencies]).to.include.members([
      'Order__c',
      'CustomMetadataRecord:Order_Config__mdt.Default',
    ]);
    expect([...customMetadataRecord!.dependencies]).to.include('CustomMetadata:Order_Config__mdt');

    expect([...emailTemplate!.dependencies]).to.include.members([
      'CustomObject:Case',
      'CustomObject:Contact',
      'VisualforcePage:CaseEmailPage',
    ]);

    expect([...layout!.dependencies]).to.include.members([
      'CustomObject:Account',
      'CustomField:Account.Name',
      'CustomField:Contact.Email',
      'VisualforcePage:AccountDashboard',
      'QuickAction:SendEmail',
      'WebLink:Account.HelpLink',
    ]);
    expect([...(layout!.optionalDependencies ?? [])]).to.include.members([
      'VisualforcePage:AccountDashboard',
      'QuickAction:SendEmail',
      'WebLink:Account.HelpLink',
    ]);

    // This fixture has no bundle definitions: casing cannot establish ownership.
    expect([...flexipage!.dependencies]).to.include.members([
      'CustomObject:Account',
      'LightningComponent:c:accountSummary',
      'LightningComponent:c:AccountChart',
      'RecordType:Enterprise',
      'QuickAction:SendEmail',
    ]);

    expect([...bot!.dependencies]).to.include.members([
      'Flow:Case_Assignment_Flow',
      'ApexClass:BotActionHandler',
      'GenAiPromptTemplate:CaseSummary',
      'Case',
    ]);

    expect([...vfPage!.dependencies]).to.include.members([
      'ApexClass:AccountController',
      'ApexClass:AccountExtension',
      'CustomObject:Account',
      'VisualforceComponent:ReusablePanel',
    ]);
  });

  it('scans Agentforce authoring bundles as AiAuthoringBundle components', async () => {
    const projectRoot = await createAgentforceFixture();
    const scanner = new MetadataScannerService();

    const result = await scanner.scan({ sourcePath: projectRoot });

    const component = result.components.find(
      (metadataComponent) =>
        metadataComponent.type === 'AiAuthoringBundle' && metadataComponent.name === 'PHP_Pacific_Haven_Agent'
    );

    expect(result.apiVersion).to.equal('66.0');
    expect(component).to.exist;
    expect([...component!.dependencies]).to.deep.equal([
      'Flow:Resolve_Case',
      'ApexClass:AgentAction',
      'GenAiPromptTemplate:CaseSummary',
    ]);
    expect(
      result.components.map((metadataComponent) => `${metadataComponent.type}:${metadataComponent.name}`)
    ).to.not.include('Bot:PHP_Pacific_Haven_Agent');
  });

  it('discovers canonical AiEvaluationDefinitions in deterministic path order with Bot dependencies', async () => {
    const projectRoot = await mkdtemp(path.join(os.tmpdir(), 'metadata-scanner-ai-evaluations-'));
    tempDirectories.push(projectRoot);
    await writeFile(
      path.join(projectRoot, 'sfdx-project.json'),
      JSON.stringify({ packageDirectories: [{ path: 'force-app', default: true }], sourceApiVersion: '67.0' })
    );
    const evaluationDir = path.join(projectRoot, 'force-app', 'main', 'default', 'aiEvaluationDefinitions');
    await mkdir(path.join(evaluationDir, 'nested'), { recursive: true });
    const definitionXml = (subjectName: string): string => `<?xml version="1.0" encoding="UTF-8"?>
<AiEvaluationDefinition xmlns="http://soap.sforce.com/2006/04/metadata">
  <subjectName>${subjectName}</subjectName>
  <subjectType>AGENT</subjectType>
</AiEvaluationDefinition>`;
    await writeFile(
      path.join(evaluationDir, 'nested', 'Zulu.aiEvaluationDefinition-meta.xml'),
      definitionXml('ZuluAgent')
    );
    await writeFile(path.join(evaluationDir, 'Alpha.aiEvaluationDefinition-meta.xml'), definitionXml('AlphaAgent'));
    await writeFile(path.join(evaluationDir, 'Ignored.xml'), definitionXml('IgnoredAgent'));

    const result = await new MetadataScannerService().scan({ sourcePath: projectRoot });
    const evaluations = result.components.filter((component) => component.type === 'AiEvaluationDefinition');

    expect(evaluations.map((component) => component.name)).to.deep.equal(['Alpha', 'Zulu']);
    expect(evaluations.map((component) => [...component.dependencies])).to.deep.equal([
      ['Bot:AlphaAgent'],
      ['Bot:ZuluAgent'],
    ]);
    const alphaEdge = result.dependencyResult.edges.find(
      (edge) => edge.from === 'AiEvaluationDefinition:Alpha' && edge.to === 'Bot:AlphaAgent'
    );
    expect(alphaEdge).to.deep.include({
      from: 'AiEvaluationDefinition:Alpha',
      to: 'Bot:AlphaAgent',
      type: 'hard',
      source: 'parser',
      reason: 'AiEvaluationDefinition subjectName identifies the evaluated Agentforce Bot.',
    });
    expect(result.errors).to.deep.equal([]);
  });

  it('scans Employee Copilot planner bundles while excluding generated AgentScript planners', async () => {
    const projectRoot = await createEmployeeCopilotFixture();
    const scanner = new MetadataScannerService();

    const result = await scanner.scan({ sourcePath: projectRoot });
    const componentIds = result.components.map(
      (metadataComponent) => `${metadataComponent.type}:${metadataComponent.name}`
    );
    const copilotPlanner = result.components.find(
      (metadataComponent) =>
        metadataComponent.type === 'GenAiPlannerBundle' && metadataComponent.name === 'PHP_Ops_Copilot_Agent'
    );

    expect(componentIds).to.include('GenAiPlannerBundle:PHP_Ops_Copilot_Agent');
    expect(componentIds).to.include('AiAuthoringBundle:PHP_Pacific_Haven_Agent');
    expect(componentIds).to.not.include('GenAiPlannerBundle:PHP_Pacific_Haven_Agent');
    expect([...copilotPlanner!.dependencies]).to.include.members([
      'Flow:Resolve_Case',
      'ApexClass:CopilotActionHandler',
      'GenAiPromptTemplate:SummarizeCase',
    ]);
  });

  it('respects .forceignore directory patterns for Agentforce authoring bundles', async () => {
    const projectRoot = await createAgentforceFixture();
    await writeFile(path.join(projectRoot, '.forceignore'), '**/aiAuthoringBundles/\n', 'utf8');
    const scanner = new MetadataScannerService();

    const result = await scanner.scan({ sourcePath: projectRoot });

    expect(
      result.components.map((metadataComponent) => `${metadataComponent.type}:${metadataComponent.name}`)
    ).to.not.include('AiAuthoringBundle:PHP_Pacific_Haven_Agent');
  });

  it('scans additional Salesforce metadata needed for wave generation', async () => {
    const projectRoot = await createExpandedMetadataFixture();
    const scanner = new MetadataScannerService();

    const result = await scanner.scan({ sourcePath: projectRoot });
    const componentIds = result.components.map(
      (metadataComponent) => `${metadataComponent.type}:${metadataComponent.name}`
    );

    expect(componentIds).to.include.members([
      'StandardValueSet:Lead.Status',
      'EmbeddedServiceConfig:Pacific_Haven',
      'Queue:Case_Support',
      'BrandingSet:Pacific_Haven',
      'DigitalExperienceBundle:site/Pacific_Haven',
      'Network:Pacific_Haven',
      'CustomSite:Pacific_Haven',
    ]);

    const embeddedServiceConfig = result.components.find(
      (metadataComponent) => metadataComponent.type === 'EmbeddedServiceConfig'
    );
    const network = result.components.find((metadataComponent) => metadataComponent.type === 'Network');
    const digitalExperience = result.components.find(
      (metadataComponent) => metadataComponent.type === 'DigitalExperienceBundle'
    );

    expect([...embeddedServiceConfig!.dependencies]).to.include.members([
      'BrandingSet:Pacific_Haven',
      'CustomSite:Pacific_Haven',
      'AiAuthoringBundle:PHP_Pacific_Haven_Agent',
    ]);
    expect([...network!.dependencies]).to.include('CustomSite:Pacific_Haven');
    expect([...digitalExperience!.dependencies]).to.include(
      'DigitalExperienceWorkspaceConfiguration:site%2FPacific_Haven'
    );
  });

  it('respects .forceignore directory patterns for additional metadata', async () => {
    const projectRoot = await createExpandedMetadataFixture();
    await writeFile(
      path.join(projectRoot, '.forceignore'),
      '**/standardValueSets/\n**/EmbeddedServiceConfig/\n',
      'utf8'
    );
    const scanner = new MetadataScannerService();

    const result = await scanner.scan({ sourcePath: projectRoot });
    const componentIds = result.components.map(
      (metadataComponent) => `${metadataComponent.type}:${metadataComponent.name}`
    );

    expect(componentIds).to.not.include('StandardValueSet:Lead.Status');
    expect(componentIds).to.not.include('EmbeddedServiceConfig:Pacific_Haven');
    expect(componentIds).to.include('Queue:Case_Support');
  });
});
