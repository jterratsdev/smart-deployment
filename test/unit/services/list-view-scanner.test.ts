import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect } from 'chai';
import { afterEach, describe, it } from 'mocha';
import { parseListView } from '../../../src/parsers/list-view-parser.js';
import { scanListViews } from '../../../src/services/scanners/list-view-scanner.js';
import { scanAdditionalMetadata } from '../../../src/services/scanners/additional-metadata-scanner.js';
import { WaveManifestService } from '../../../src/deployment/wave-manifest-service.js';
import { listViewColumnReference } from '../../../src/dependencies/list-view-column-reference.js';
import { listViewFilterReference } from '../../../src/dependencies/list-view-filter-reference.js';

const xml = (body = '', name = 'Open') =>
  `<ListView><fullName>${name}</fullName><label>Open</label><filterScope>Everything</filterScope>${body}</ListView>`;

describe('ListView inventory', () => {
  const roots: string[] = [];
  afterEach(async () => Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))));

  it('retains custom field prerequisites and opaque standard display aliases', () => {
    const dependencies = parseListView(
      'pkg__Invoice__c.Open',
      xml(
        '<columns>pkg__Amount__c</columns><columns>NAME</columns><filters><field>pkg__Status__c</field><operation>equals</operation></filters><filters><field>ACCOUNT.PHONE1</field><operation>equals</operation></filters>'
      )
    );
    expect([...dependencies]).to.have.members([
      'CustomObject:pkg__Invoice__c',
      'CustomField:pkg__Invoice__c.pkg__Amount__c',
      'CustomField:pkg__Invoice__c.pkg__Status__c',
      listViewColumnReference('pkg__Invoice__c.Open', ['pkg__Amount__c', 'NAME'], 1),
      listViewFilterReference(
        'pkg__Invoice__c.Open',
        {
          scope: 'Everything',
          logic: '',
          filters: [
            { field: 'pkg__Status__c', operation: 'equals' },
            { field: 'ACCOUNT.PHONE1', operation: 'equals' },
          ],
        },
        1
      ),
    ]);
  });

  it('preserves queue, group and role dependencies without inventing all-user resources', () => {
    const dependencies = parseListView(
      'Case.Open',
      xml(
        '<queue>Support</queue><sharedTo><allInternalUsers/><groups>One</groups><groups>Two</groups><roleAndSubordinates>Sales</roleAndSubordinates><territory>North</territory></sharedTo>'
      )
    );
    expect([...dependencies]).to.have.members([
      'CustomObject:Case',
      'Queue:Support',
      'Group:One',
      'Group:Two',
      'Role:Sales',
      'ListViewSharing:territory:North',
    ]);
  });

  it('accepts a default view with no explicit columns or filters', () => {
    expect([...parseListView('Account.Open', xml())]).to.deep.equal(['CustomObject:Account']);
  });

  it('rejects malformed and inconsistent definitions', () => {
    for (const [name, content] of [
      ['Open', xml()],
      ['Account.Open', '<ListView>'],
      ['Account.Open', '<CustomObject/>'],
      ['Account.Open', xml('', 'Wrong')],
      ['Account.Open', xml('<filters/>')],
      ['Account.Open', xml('<sharedTo><groups/></sharedTo>')],
    ]) {
      expect(() => parseListView(name, content)).to.throw();
    }
  });

  it('uses object-qualified identities, honors ignores and reports invalid files', async () => {
    const root = await mkdtemp(join(tmpdir(), 'list-view-inventory-'));
    roots.push(root);
    const dir = join(root, 'objects', 'Account', 'listViews');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'Open.listView-meta.xml'), xml());
    await writeFile(join(dir, 'Ignored.listView-meta.xml'), xml('', 'Ignored'));
    await writeFile(join(dir, 'Broken.listView-meta.xml'), '<ListView>');
    const errors: string[] = [];
    const components = await scanListViews(root, errors, (file) => file.includes('Ignored'));
    expect(components.map((component) => `${component.type}:${component.name}`)).to.deep.equal([
      'ListView:Account.Open',
    ]);
    expect(components[0].dependencyDetails).to.deep.equal([
      { nodeId: 'CustomObject:Account', kind: 'hard', source: 'parser' },
    ]);
    expect(errors).to.have.length(1);
    const all = await scanAdditionalMetadata(root, [], (file) => /Ignored|Broken/.test(file));
    expect(all.map((component) => `${component.type}:${component.name}`)).to.deep.equal(['ListView:Account.Open']);
    const componentMap = new Map(all.map((component) => [`${component.type}:${component.name}`, component]));
    const manifest = await new WaveManifestService().generateManifest({
      baseDir: root,
      waveNumber: 1,
      components: [...componentMap.keys()],
      componentMap,
      apiVersion: '67.0',
    });
    expect(await readFile(manifest, 'utf8'))
      .to.include('<name>ListView</name>')
      .and.include('<members>Account.Open</members>');
    expect(await readFile(join(dir, 'Open.listView-meta.xml'), 'utf8')).to.equal(xml());
  });
});
