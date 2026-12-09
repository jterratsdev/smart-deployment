import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { expect } from 'chai';
import { describe, it } from 'mocha';
import { parseProfile } from '../../../src/parsers/profile-parser.js';
import { parsePermissionSet } from '../../../src/parsers/permission-set-parser.js';

describe('Permission field dependency identities', () => {
  for (const [root, parse] of [
    ['Profile', parseProfile],
    ['PermissionSet', parsePermissionSet],
  ] as const) {
    it(`${root} binds the Case metadata name without rewriting grants or guessing other aliases`, async () => {
      const directory = await mkdtemp(path.join(os.tmpdir(), 'permission-field-identity-'));
      try {
        const file = path.join(directory, 'permission.xml');
        const names = [
          'Case.ClosedOnCreate',
          'Case.IsClosedOnCreate',
          'Case.ClosedOnCreate__c',
          'Contact.ClosedOnCreate',
          'Idea.Attachment',
        ];
        const xml = `<${root}><label>Example</label>${names
          .map(
            (field) =>
              `<fieldPermissions><field>${field}</field><readable>true</readable><editable>false</editable></fieldPermissions>`
          )
          .join(
            ''
          )}<fieldPermissions><field>Case.Denied__c</field><readable>false</readable><editable>false</editable></fieldPermissions></${root}>`;
        await writeFile(file, xml);
        const result = await parse(file, 'Example');
        expect(result.fieldPermissions).to.deep.equal(names);
        expect(result.dependencies.fields).to.deep.equal([
          'Case.IsClosedOnCreate',
          'Case.ClosedOnCreate__c',
          'Contact.ClosedOnCreate',
          'PermissionField:Idea.Attachment',
        ]);
        expect(await readFile(file, 'utf8')).to.equal(xml);
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    });
  }
});
