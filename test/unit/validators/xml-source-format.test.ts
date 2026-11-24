import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { expect } from 'chai';
import { after, before, describe, it } from 'mocha';
import { XmlMetadataValidator } from '../../../src/validators/xml-metadata-validator.js';
import { detectMetadataType } from '../../../src/validators/xml/xml-schema-rules.js';

describe('XML source-format validation', () => {
  let directory: string;
  const validator = new XmlMetadataValidator();
  before(async () => {
    directory = await fs.mkdtemp(path.join(tmpdir(), 'sd-xml-source-'));
  });
  after(async () => fs.rm(directory, { recursive: true, force: true }));

  async function validate(filename: string, content: string) {
    const file = path.join(directory, filename);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, content);
    return validator.validateFile(file);
  }

  for (const [filename, root] of [
    ['objects/Account/fields/Foo__c.field-meta.xml', 'CustomField'],
    ['objects/Account/recordTypes/Business.recordType-meta.xml', 'RecordType'],
    ['objects/Account/webLinks/Search.webLink-meta.xml', 'WebLink'],
    ['objects/Account/Account.object-meta.xml', 'CustomObject'],
    ['profiles/Admin.profile-meta.xml', 'Profile'],
    ['permissionsets/Reader.permissionset-meta.xml', 'PermissionSet'],
  ]) {
    it(`recognizes ${root} source files on both path styles`, async () => {
      expect(detectMetadataType(filename)).to.equal(root);
      expect(detectMetadataType(`C:\\project\\${filename.replace(/\//g, '\\')}`)).to.equal(root);
      const result = await validate(filename, `<${root}/>`);
      expect(result.isValid, JSON.stringify(result.errors)).to.equal(true);
    });
    it(`rejects the wrong root for ${root}`, async () => {
      const result = await validate(filename, `<Other><${root}/></Other>`);
      expect(result.isValid).to.equal(false);
      expect(result.errors.some((error) => error.type === 'schema')).to.equal(true);
    });
  }

  it('requires direct Apex status even when nested, commented, or CDATA text has status', async () => {
    const result = await validate(
      'Example.cls-meta.xml',
      `<ApexClass>
      <!-- <status>Active</status> -->
      <description><![CDATA[<status>Active</status>]]></description>
      <nested><status>Active</status></nested>
    </ApexClass>`
    );
    expect(result.isValid).to.equal(false);
    expect(result.errors).to.deep.include({
      type: 'schema',
      message: 'Missing required field: status',
      severity: 'error',
    });
  });

  it('accepts prefixed roots and direct fields, comments, CDATA and no declaration', async () => {
    const result = await validate(
      'Example.cls-meta.xml',
      `<!-- <Other> -->
      <sf:ApexClass xmlns:sf="http://soap.sforce.com/2006/04/metadata">
        <sf:status>Active</sf:status><sf:apiVersion>68.0</sf:apiVersion>
        <sf:description><![CDATA[<field>class</field><apiVersion>1.0</apiVersion>]]></sf:description>
      </sf:ApexClass>`
    );
    expect(result.isValid, JSON.stringify(result.errors)).to.equal(true);
    expect(result.errors).to.deep.equal([]);
    expect(result.warnings.some((warning) => warning.message.includes('newer than tested'))).to.equal(true);
  });

  it('distinguishes ApexClass from ApexTrigger', async () => {
    const result = await validate('Example.trigger-meta.xml', '<ApexClass><status>Active</status></ApexClass>');
    expect(result.isValid).to.equal(false);
  });

  it('requires labels for custom objects while allowing standard customization fragments', async () => {
    const custom = await validate('objects/Foo__c/Foo__c.object-meta.xml', '<CustomObject/>');
    const standard = await validate('objects/Account/Account.object-meta.xml', '<CustomObject/>');
    expect(custom.errors.some((error) => error.message.includes('label'))).to.equal(true);
    expect(standard.isValid).to.equal(true);
  });

  for (const content of [
    '<ApexClass>\n<status>Active</ApexClass>',
    '<ApexClass bad=unquoted><status>Active</status></ApexClass>',
    '<ApexClass><status>Active</status></ApexClass><Other/>',
    '<ApexClass/><ApexClass/>',
  ]) {
    it(`rejects malformed XML without cascading schema/reference checks: ${content}`, async () => {
      const result = await validate('Bad.cls-meta.xml', content);
      expect(result.isValid).to.equal(false);
      expect(result.errors.map((error) => error.type)).to.deep.equal(['syntax']);
      expect(result.warnings).to.deep.equal([]);
    });
  }

  it('preserves parser line and column on malformed XML', async () => {
    const result = await validate('Bad.cls-meta.xml', '<ApexClass>\n<status>Active</ApexClass>');
    expect(result.errors[0].line).to.equal(2);
    expect(result.errors[0].column).to.be.a('number').greaterThan(0);
  });

  it('validates unknown metadata syntax only', async () => {
    const result = await validate(
      'objects/Account/unknown.item-meta.xml',
      '<Unknown><field>class</field><apiVersion>1.0</apiVersion></Unknown>'
    );
    expect(result.isValid).to.equal(true);
    expect(result.errors).to.deep.equal([]);
    expect(result.warnings).to.deep.equal([]);
  });
  it('accepts retrieved standard object and qualified field references without Apex keyword restrictions', async () => {
    const result = await validate(
      'Admin.profile-meta.xml',
      `<Profile>
      <objectPermissions><object>Case</object></objectPermissions>
      <fieldPermissions><field>Account.Type</field></fieldPermissions>
      <fieldPermissions><field>Case.Subject</field></fieldPermissions>
    </Profile>`
    );
    expect(result.isValid).to.equal(true);
    expect(result.errors).to.deep.equal([]);
    expect(result.warnings).to.deep.equal([]);
  });

  it('accepts standard Type fields and custom settings without pluralLabel or API version', async () => {
    const result = await validate(
      'Settings__c.object-meta.xml',
      `<CustomObject>
      <customSettingsType>Hierarchy</customSettingsType><label>Settings</label>
      <compactLayouts><fields>Type</fields></compactLayouts>
    </CustomObject>`
    );
    expect(result.isValid).to.equal(true);
    expect(result.warnings).to.deep.equal([]);
  });

  it('still warns for malformed qualified field references', async () => {
    const result = await validate(
      'Bad.profile-meta.xml',
      '<Profile><fieldPermissions><field>Account..Type</field></fieldPermissions></Profile>'
    );
    expect(result.errors.some((error) => error.type === 'reference')).to.equal(true);
  });
});
