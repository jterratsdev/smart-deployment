import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect } from 'chai';
import { afterEach, describe, it } from 'mocha';
import {
  parseEmailTemplateComponent,
  parseFlexiPageComponent,
  parseLayoutComponent,
  parseVisualforceComponent,
} from '../../../src/services/scanners/experience-metadata-scanner.js';

describe('experience-metadata-scanner helpers', () => {
  const tempDirectories: string[] = [];

  it('preserves email folder identities and reads the source-format body', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'email-source-identity-'));
    tempDirectories.push(root);
    const templates = [];
    for (const folder of ['unfiled$public', 'Support']) {
      const directory = path.join(root, 'email', folder);
      await mkdir(directory, { recursive: true });
      const metadataPath = path.join(directory, 'Invitation.email-meta.xml');
      await writeFile(metadataPath, '<EmailTemplate><name>Display label</name><type>text</type></EmailTemplate>');
      await writeFile(path.join(directory, 'Invitation.email'), '{!Case.Subject}');
      templates.push(await parseEmailTemplateComponent(metadataPath, async () => true));
    }
    expect(templates.map((template) => template!.name)).to.deep.equal([
      'unfiled$public/Invitation',
      'Support/Invitation',
    ]);
    for (const template of templates) expect([...template!.dependencies]).to.include('CustomObject:Case');
  });

  it('binds layout and related-list buttons without merging their owners', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'layout-button-owners-'));
    tempDirectories.push(root);
    const file = path.join(root, 'Account-Details.layout-meta.xml');
    await writeFile(
      file,
      `<Layout>
      <customButtons>Help</customButtons><customButtons>Contact.Qualified</customButtons>
      <relatedLists><relatedList>Child__c.Parent__c</relatedList><customButtons>Help</customButtons></relatedLists>
      <relatedLists><relatedList>RelatedContactList</relatedList><customButtons>Help</customButtons></relatedLists>
      <platformActionList><actionListContext>Record</actionListContext><platformActionListItems>
        <actionType>CustomButton</actionType><actionName>Google_Info</actionName>
      </platformActionListItems></platformActionList>
    </Layout>`
    );
    const component = await parseLayoutComponent(file);
    const buttons = [
      'WebLink:Account.Help',
      'WebLink:Contact.Qualified',
      'WebLink:Child__c.Help',
      'LayoutRelatedListButton:Account:RelatedContactList:Help',
      'WebLink:Account.Google_Info',
    ];
    expect([...component!.dependencies]).to.have.members([
      'CustomObject:Account',
      'CustomField:Child__c.Parent__c',
      ...buttons,
    ]);
    expect([...component!.optionalDependencies!]).to.have.members(buttons);
  });

  it('retains global publisher actions without inventing a Global object prerequisite', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'layout-global-publisher-'));
    tempDirectories.push(root);
    const file = path.join(root, 'Global-Global Layout.layout-meta.xml');
    await writeFile(
      file,
      `<Layout><platformActionList><actionListContext>Global</actionListContext>
        <platformActionListItems><actionType>QuickAction</actionType><actionName>New_Battle_Station</actionName></platformActionListItems>
      </platformActionList><quickActionList><quickActionListItems>
        <quickActionName>NewContact</quickActionName>
      </quickActionListItems></quickActionList></Layout>`
    );
    const component = await parseLayoutComponent(file);
    expect(component!.name).to.equal('Global-Global Layout');
    expect([...component!.dependencies]).to.have.members(['QuickAction:New_Battle_Station', 'QuickAction:NewContact']);
  });

  it('keeps a button in an unknown action context unresolved', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'layout-button-context-'));
    tempDirectories.push(root);
    const file = path.join(root, 'Account-Details.layout-meta.xml');
    await writeFile(
      file,
      `<Layout><platformActionList>
      <actionListContext>Global</actionListContext><platformActionListItems>
        <actionType>CustomButton</actionType><actionName>Help</actionName>
      </platformActionListItems></platformActionList></Layout>`
    );
    const component = await parseLayoutComponent(file);
    expect([...component!.dependencies]).to.have.members(['CustomObject:Account', 'LayoutButton:Account:Global:Help']);
  });

  for (const [namedLayout, owner] of [
    ['UserAlt', 'User'],
    ['CommunityMemberLayout', 'User'],
    ['CaseClose', 'Case'],
    ['LiveChatTranscriptActive', 'LiveChatTranscript'],
    ['LiveChatTranscriptWaiting', 'LiveChatTranscript'],
  ]) {
    it(`binds ${namedLayout} fields and links to ${owner} without renaming the layout`, async () => {
      const root = await mkdtemp(path.join(os.tmpdir(), 'layout-named-owner-'));
      tempDirectories.push(root);
      const name = `${namedLayout}-Profile`;
      const file = path.join(root, `${name}.layout-meta.xml`);
      await writeFile(
        file,
        `<Layout><layoutSections><layoutColumns>
        <layoutItems><field>Alias</field></layoutItems>
        <layoutItems><field>Custom__c</field></layoutItems>
        <layoutItems><field>Contact.Email</field></layoutItems>
        <layoutItems><customLink>Help</customLink></layoutItems>
      </layoutColumns></layoutSections></Layout>`
      );
      const layout = await parseLayoutComponent(file);
      expect(layout!.name).to.equal(name);
      expect([...layout!.dependencies]).to.have.members([
        `CustomObject:${owner}`,
        `CustomField:${owner}.Alias`,
        `CustomField:${owner}.Custom__c`,
        'CustomField:Contact.Email',
        `WebLink:${owner}.Help`,
      ]);
      expect([...layout!.optionalDependencies!]).to.have.members([`WebLink:${owner}.Help`]);
    });
  }

  it('preserves unknown layout owners and custom objects resembling named layouts', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'layout-unknown-owner-'));
    tempDirectories.push(root);
    await Promise.all(
      ['UserAlt__c', 'OtherNamedLayout', 'CaseClose__c', 'LiveChatTranscriptUnknown', 'Global__c'].map(
        async (owner) => {
          const file = path.join(root, `${owner}-Details.layout-meta.xml`);
          await writeFile(
            file,
            '<Layout><layoutSections><layoutColumns><layoutItems><field>Name</field></layoutItems></layoutColumns></layoutSections></Layout>'
          );
          const layout = await parseLayoutComponent(file);
          expect([...layout!.dependencies]).to.have.members([`CustomObject:${owner}`, `CustomField:${owner}.Name`]);
        }
      )
    );
  });

  it('binds explicit related-list lookup and custom columns to the child object', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'layout-child-fields-'));
    tempDirectories.push(root);
    const file = path.join(root, 'Book__c-Details.layout-meta.xml');
    await writeFile(
      file,
      `<Layout>
      <relatedLists><relatedList>pkg__Review__c.pkg__Book__c</relatedList>
        <fields>pkg__Rating__c</fields><fields>NAME</fields>
        <fields>Author__c.NAME</fields>
      </relatedLists>
      <relatedLists><relatedList>RelatedContactList</relatedList><fields>Other__c</fields></relatedLists>
      <relatedLists><relatedList>Orders__x.customerID__c</relatedList></relatedLists>
    </Layout>`
    );
    const component = await parseLayoutComponent(file);
    expect([...component!.dependencies]).to.have.members([
      'CustomObject:Book__c',
      'CustomField:pkg__Review__c.pkg__Book__c',
      'CustomField:pkg__Review__c.pkg__Rating__c',
      'CustomField:Orders__x.customerID__c',
      'LayoutRelatedListColumn:Book__c:pkg__Review__c.pkg__Book__c:Author__c.NAME',
      'LayoutRelatedListColumn:Book__c:RelatedContactList:Other__c',
    ]);
  });

  it('retains related-list configuration without claiming aliases are deployable or valid', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'layout-column-config-'));
    tempDirectories.push(root);
    const file = path.join(root, 'Case-Details.layout-meta.xml');
    const xml = `<Layout>
      <layoutSections><layoutColumns><layoutItems><field>Status</field></layoutItems></layoutColumns></layoutSections>
      <relatedLists><relatedList>RelatedSolutionList</relatedList><fields>SOLUTION.ISSUE</fields></relatedLists>
      <relatedLists><relatedList>RelatedContactList</relatedList><fields>NAME</fields></relatedLists>
      <relatedLists><relatedList>UnknownStandardList</relatedList><fields>NAME</fields></relatedLists>
      <relatedLists><relatedList>Unknown__r</relatedList><fields>NAME</fields></relatedLists>
    </Layout>`;
    await writeFile(file, xml);
    const component = await parseLayoutComponent(file);
    expect([...component!.dependencies]).to.have.members([
      'CustomObject:Case',
      'CustomField:Case.Status',
      'LayoutRelatedList:Case:Unknown__r',
    ]);
    expect(component!.facts).to.deep.equal({
      kind: 'layout',
      ownerReferences: ['CustomField:Case.Status'],
      relatedLists: ['RelatedSolutionList', 'RelatedContactList', 'UnknownStandardList', 'Unknown__r'],
      relatedListColumns: [
        { relatedList: 'RelatedSolutionList', column: 'SOLUTION.ISSUE' },
        { relatedList: 'RelatedContactList', column: 'NAME' },
        { relatedList: 'UnknownStandardList', column: 'NAME' },
        { relatedList: 'Unknown__r', column: 'NAME' },
      ],
    });
    expect(await readFile(file, 'utf8')).to.equal(xml);
  });

  it('retains custom controller objects and unresolved email merge identities as schema dependencies', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'experience-object-identity-'));
    tempDirectories.push(root);
    const pagePath = path.join(root, 'Invoice.page');
    await writeFile(pagePath, '<apex:page standardController="pkg__Invoice__c" extensions="InvoiceExtension"/>');
    const page = await parseVisualforceComponent(pagePath);
    expect([...page!.dependencies]).to.have.members(['CustomObject:pkg__Invoice__c', 'ApexClass:InvoiceExtension']);
    const metadataPath = path.join(root, 'Invitation.email-meta.xml');
    await writeFile(metadataPath, '<EmailTemplate><name>Invitation</name><type>text</type></EmailTemplate>');
    await writeFile(path.join(root, 'Invitation.email'), '{!Sending_User.Unknown__c}');
    const email = await parseEmailTemplateComponent(metadataPath, async () => true);
    expect([...email!.dependencies]).to.have.members(['CustomObject:Sending_User']);
  });

  it('binds documented Classic user merge fields without assuming the recipient context', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'email-user-context-'));
    tempDirectories.push(root);
    const metadataPath = path.join(root, 'Invitation.email-meta.xml');
    await writeFile(
      metadataPath,
      '<EmailTemplate><name>Invitation</name><type>text</type><uiType>Aloha</uiType></EmailTemplate>'
    );
    await writeFile(
      path.join(root, 'Invitation.email'),
      '{!Receiving_User.FirstName} {!Receiving_User.Username} {!Sending_User.Name}'
    );
    const email = await parseEmailTemplateComponent(metadataPath, async () => true);
    expect([...email!.dependencies]).to.have.members([
      'CustomObject:User',
      'CustomObject:Contact',
      'CustomField:User.FirstName',
      'CustomField:Contact.FirstName',
      'CustomField:User.Username',
      'CustomField:User.Name',
    ]);
  });

  it('preserves unverified user merge fields and templates outside Classic', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'email-unknown-context-'));
    tempDirectories.push(root);
    for (const [type, uiType, body] of [
      ['visualforce', 'Aloha', '{!Receiving_User.FirstName}'],
      ['text', 'SFX', '{!Receiving_User.FirstName}'],
      ['text', 'Aloha', '{!Receiving_User.Unknown__c} {!Receiving_User.Manager.FirstName}'],
    ]) {
      const metadataPath = path.join(root, 'Invitation.email-meta.xml');
      await writeFile(
        metadataPath,
        `<EmailTemplate><name>Invitation</name><type>${type}</type><uiType>${uiType}</uiType></EmailTemplate>`
      );
      await writeFile(path.join(root, 'Invitation.email'), body);
      const email = await parseEmailTemplateComponent(metadataPath, async () => true);
      expect([...email!.dependencies]).to.have.members(['CustomObject:Receiving_User']);
    }
  });

  it('recognizes exact Classic registration runtime fields without removing real object dependencies', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'email-registration-context-'));
    tempDirectories.push(root);
    const metadataPath = path.join(root, 'Registration.email-meta.xml');
    await writeFile(metadataPath, '<EmailTemplate><type>text</type><uiType>Aloha</uiType></EmailTemplate>');
    const body = [
      'HeadlessAuth.FirstName',
      'HeadlessAuth.LastName',
      'HeadlessAuth.Username',
      'Verification.Code',
      'EmailVerify.Url',
      'Pwdless_New_User.FirstName',
      'Pwdless_New_User.Username',
      'ChgEmailVer.OldEmail',
      'ChgEmailVer.NewEmail',
      'ChgEmailVer.Url',
      'Account.Name',
      'Custom__c.Name',
    ]
      .map((field) => `{!${field}}`)
      .join(' ');
    await writeFile(path.join(root, 'Registration.email'), body);
    const email = await parseEmailTemplateComponent(metadataPath, async () => true);
    expect([...email!.dependencies]).to.have.members(['CustomObject:Account', 'CustomObject:Custom__c']);
    expect(await readFile(path.join(root, 'Registration.email'), 'utf8')).to.equal(body);
  });

  it('retains unknown registration tokens and tokens outside Classic as dependencies', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'email-registration-unknown-'));
    tempDirectories.push(root);
    await Promise.all(
      [
        ['text', 'Aloha', 'HeadlessAuth.Unknown__c'],
        ['text', 'Aloha', 'HeadlessAuth.Manager.FirstName'],
        ['text', 'Aloha', 'HeadlessAuth__c.FirstName'],
        ['visualforce', 'Aloha', 'HeadlessAuth.FirstName'],
        ['text', 'SFX', 'HeadlessAuth.FirstName'],
      ].map(async ([type, uiType, field], index) => {
        const metadataPath = path.join(root, `Registration${index}.email-meta.xml`);
        await writeFile(metadataPath, `<EmailTemplate><type>${type}</type><uiType>${uiType}</uiType></EmailTemplate>`);
        await writeFile(metadataPath.replace('-meta.xml', ''), `{!${field}}`);
        const email = await parseEmailTemplateComponent(metadataPath, async () => true);
        expect([...email!.dependencies]).to.have.members([`CustomObject:${field.split('.')[0]}`]);
      })
    );
  });

  it('qualifies layout web links with the owner while preserving explicit identities', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'layout-weblink-'));
    tempDirectories.push(root);
    const file = path.join(root, 'Account-Details.layout-meta.xml');
    await writeFile(
      file,
      `<Layout><layoutSections><layoutColumns>
      <layoutItems><customLink>Billing</customLink></layoutItems>
      <layoutItems><customLink>Account.Qualified</customLink></layoutItems>
      <layoutItems><customLink>pkg__Help</customLink></layoutItems>
    </layoutColumns></layoutSections></Layout>`
    );
    const component = await parseLayoutComponent(file);
    const links = ['WebLink:Account.Billing', 'WebLink:Account.Qualified', 'WebLink:Account.pkg__Help'];
    expect([...component!.dependencies]).to.have.members(['CustomObject:Account', ...links]);
    expect([...component!.optionalDependencies!]).to.have.members(links);
  });

  it('matches local Visualforce references to component identities without dropping external namespaces', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'vf-local-reference-'));
    tempDirectories.push(root);
    const pagePath = path.join(root, 'Login.page');
    const componentPath = path.join(root, 'SiteLogin.component');
    await writeFile(pagePath, '<apex:page><c:SiteLogin/><c:Missing/><pkg:SiteLogin/><site:previewAs/></apex:page>');
    await writeFile(componentPath, '<apex:component><c:Missing/></apex:component>');
    const page = await parseVisualforceComponent(pagePath);
    const component = await parseVisualforceComponent(componentPath);
    expect([...page!.dependencies]).to.have.members([
      `${component!.type}:${component!.name}`,
      'VisualforceComponent:Missing',
      'VisualforceComponent:pkg:SiteLogin',
      'VisualforceComponent:site:previewAs',
    ]);
    expect([...component!.dependencies]).to.have.members(['VisualforceComponent:Missing']);
  });

  it('resolves a layout mini-view relationship as an owning-object field', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'layout-related-field-'));
    tempDirectories.push(root);
    const file = path.join(root, 'Contact-Contact Layout.layout-meta.xml');
    await writeFile(file, '<Layout><relatedObjects>AccountId</relatedObjects></Layout>');
    const component = await parseLayoutComponent(file);
    expect([...component!.dependencies]).to.have.members(['CustomObject:Contact', 'CustomField:Contact.AccountId']);
    expect([...component!.dependencies]).not.to.include('CustomObject:AccountId');
  });

  async function createFixture(): Promise<string> {
    const projectRoot = await mkdtemp(path.join(os.tmpdir(), 'experience-metadata-scanner-'));
    tempDirectories.push(projectRoot);

    const baseDir = path.join(projectRoot, 'force-app', 'main', 'default');
    await Promise.all([
      mkdir(path.join(baseDir, 'email'), { recursive: true }),
      mkdir(path.join(baseDir, 'layouts'), { recursive: true }),
      mkdir(path.join(baseDir, 'flexipages'), { recursive: true }),
      mkdir(path.join(baseDir, 'pages'), { recursive: true }),
    ]);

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
      path.join(baseDir, 'pages', 'AccountConsole.page'),
      `<apex:page controller="AccountController" extensions="AccountExtension" standardController="Account">
  <c:ReusablePanel />
</apex:page>`
    );

    return baseDir;
  }

  afterEach(async () => {
    await Promise.all(tempDirectories.splice(0).map(async (dir) => rm(dir, { recursive: true, force: true })));
  });

  it('preserves layout, flexipage, email template, and visualforce dependency mapping', async () => {
    const baseDir = await createFixture();

    const [layout, flexipage, emailTemplate, visualforcePage] = await Promise.all([
      parseLayoutComponent(path.join(baseDir, 'layouts', 'Account-Console Layout.layout-meta.xml')),
      parseFlexiPageComponent(path.join(baseDir, 'flexipages', 'Account_Record_Page.flexipage-meta.xml')),
      parseEmailTemplateComponent(
        path.join(baseDir, 'email', 'CaseUpdate.email-meta.xml'),
        async (filePath: string): Promise<boolean> => {
          try {
            await import('node:fs/promises').then(({ access }) => access(filePath));
            return true;
          } catch {
            return false;
          }
        }
      ),
      parseVisualforceComponent(path.join(baseDir, 'pages', 'AccountConsole.page')),
    ]);

    expect(layout).to.exist;
    expect(flexipage).to.exist;
    expect(emailTemplate).to.exist;
    expect(visualforcePage).to.exist;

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

    expect([...flexipage!.dependencies]).to.include.members([
      'CustomObject:Account',
      'LightningComponent:c:accountSummary',
      'LightningComponent:c:AccountChart',
      'RecordType:Enterprise',
      'QuickAction:SendEmail',
    ]);

    expect([...emailTemplate!.dependencies]).to.include.members([
      'CustomObject:Case',
      'CustomObject:Contact',
      'VisualforcePage:CaseEmailPage',
    ]);

    expect([...visualforcePage!.dependencies]).to.include.members([
      'ApexClass:AccountController',
      'ApexClass:AccountExtension',
      'CustomObject:Account',
      'VisualforceComponent:ReusablePanel',
    ]);
  });
});
