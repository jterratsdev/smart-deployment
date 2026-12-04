import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect } from 'chai';
import { afterEach, describe, it } from 'mocha';
import { parseFlexiPageComponent } from '../../../src/services/scanners/experience-metadata-scanner.js';
import { buildExecutionProjection, resolvePlatformReferences } from '../../../src/dependencies/reference-resolution.js';

describe('FlexiPage list view prerequisites', () => {
  const roots: string[] = [];
  afterEach(async () => Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))));

  async function page(properties: string, name = 'flexipage:filterListCard') {
    const root = await mkdtemp(join(tmpdir(), 'flexipage-list-view-'));
    roots.push(root);
    const file = join(root, 'Filtered.flexipage-meta.xml');
    await writeFile(
      file,
      `<FlexiPage><masterLabel>Filtered</masterLabel><type>AppPage</type><flexiPageRegions><name>main</name><type>Region</type><itemInstances><componentInstance>${properties}<componentName>${name}</componentName></componentInstance></itemInstances></flexiPageRegions></FlexiPage>`
    );
    return (await parseFlexiPageComponent(file))!;
  }

  const property = (name: string, value: string) =>
    `<componentInstanceProperties><name>${name}</name><value>${value}</value></componentInstanceProperties>`;

  it('keeps the exact object and namespaced list view after resolving the standard component', async () => {
    const component = await page(property('entityName', 'pkg__Invoice__c') + property('filterName', 'pkg__Open'));
    expect([...component.dependencies]).to.have.members([
      'flexipage:filterListCard',
      'CustomObject:pkg__Invoice__c',
      'ListView:pkg__Invoice__c.pkg__Open',
    ]);
    const graph = new Map([['FlexiPage:Filtered', component.dependencies]]);
    const projection = buildExecutionProjection(
      graph,
      resolvePlatformReferences([...component.dependencies], '67.0', '2026-12-04T12:00:00.000Z')
    );
    expect([...projection.graph.get('FlexiPage:Filtered')!]).to.have.members([
      'CustomObject:pkg__Invoice__c',
      'ListView:pkg__Invoice__c.pkg__Open',
    ]);
    expect(component.dependencies.has('flexipage:filterListCard')).to.equal(true);
  });

  it('does not guess an object when only filterName is present', async () => {
    const component = await page(property('filterName', 'All'));
    expect([...component.dependencies]).to.have.members(['flexipage:filterListCard', 'FlexiPageListView:All']);
  });

  it('keeps the object without inventing a default view', async () => {
    const component = await page(property('entityName', 'Account'));
    expect([...component.dependencies]).to.have.members(['flexipage:filterListCard', 'CustomObject:Account']);
  });

  it('does not interpret a custom component with matching property names', async () => {
    const component = await page(
      property('entityName', 'Account') + property('filterName', 'MyAccounts'),
      'vendor:filterListCard'
    );
    expect([...component.dependencies]).to.deep.equal(['vendor:filterListCard']);
    expect(
      resolvePlatformReferences(
        ['vendor:filterListCard', 'flexipage:filterListCardCustom'],
        '67.0',
        '2026-12-04T12:00:00.000Z'
      ).observations
    ).to.deep.equal([]);
  });
});
