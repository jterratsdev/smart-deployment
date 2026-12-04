import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect } from 'chai';
import { afterEach, describe, it } from 'mocha';
import { parseFlexiPageComponent } from '../../../src/services/scanners/experience-metadata-scanner.js';
import { buildExecutionProjection, resolvePlatformReferences } from '../../../src/dependencies/reference-resolution.js';

describe('FlexiPage recent items object prerequisites', () => {
  const roots: string[] = [];
  afterEach(async () => Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))));

  async function page(properties: string, component = 'flexipage:recentItems') {
    const root = await mkdtemp(join(tmpdir(), 'recent-items-'));
    roots.push(root);
    const file = join(root, 'Recent.flexipage-meta.xml');
    await writeFile(
      file,
      `<FlexiPage><masterLabel>Recent</masterLabel><type>AppPage</type><flexiPageRegions><name>main</name><type>Region</type><itemInstances><componentInstance>${properties}<componentName>${component}</componentName></componentInstance></itemInstances></flexiPageRegions></FlexiPage>`
    );
    return (await parseFlexiPageComponent(file))!;
  }

  for (const value of [
    '<value>Account, pkg__Invoice__c,Account</value>',
    '<valueList><valueListItems><value>Account</value></valueListItems><valueListItems><value>pkg__Invoice__c</value></valueListItems></valueList>',
  ]) {
    it(`retains object prerequisites from ${
      value.startsWith('<valueList>') ? 'current valueList' : 'legacy comma-separated values'
    }`, async () => {
      const component = await page(
        `<componentInstanceProperties><name>entityNames</name>${value}</componentInstanceProperties>`
      );
      expect([...component.dependencies]).to.have.members([
        'flexipage:recentItems',
        'CustomObject:Account',
        'CustomObject:pkg__Invoice__c',
      ]);
      const graph = new Map([
        ['FlexiPage:Recent', component.dependencies],
        ['CustomObject:pkg__Invoice__c', new Set<string>()],
      ]);
      const result = buildExecutionProjection(
        graph,
        resolvePlatformReferences([...component.dependencies], '67.0', '2026-12-04T12:00:00.000Z')
      );
      expect([...result.graph.get('FlexiPage:Recent')!]).to.have.members([
        'CustomObject:Account',
        'CustomObject:pkg__Invoice__c',
      ]);
      expect(component.dependencies.has('flexipage:recentItems')).to.equal(true);
    });
  }

  it('retains a singleton valueList object alongside unrelated properties', async () => {
    const component = await page(
      '<componentInstanceProperties><name>label</name><value>Accounts</value></componentInstanceProperties>' +
        '<componentInstanceProperties><name>entityNames</name><valueList><valueListItems><value>Account</value></valueListItems></valueList></componentInstanceProperties>'
    );
    expect([...component.dependencies]).to.have.members(['flexipage:recentItems', 'CustomObject:Account']);
  });

  it('does not invent objects when entityNames is absent', async () => {
    const component = await page('');
    expect([...component.dependencies]).to.deep.equal(['flexipage:recentItems']);
  });

  it('does not interpret a custom component property as a standard recent-items contract', async () => {
    const component = await page(
      '<componentInstanceProperties><name>entityNames</name><value>Account</value></componentInstanceProperties>',
      'vendor:recentItems'
    );
    expect([...component.dependencies]).to.deep.equal(['vendor:recentItems']);
    expect(
      resolvePlatformReferences(
        ['flexipage:recentItemsCustom', 'vendor:recentItems', 'LightningComponentBundle:recentItems'],
        '67.0',
        '2026-12-04T12:00:00.000Z'
      ).observations
    ).to.deep.equal([]);
  });
});
