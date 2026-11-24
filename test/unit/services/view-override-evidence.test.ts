import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect } from 'chai';
import { describe, it } from 'mocha';
import { parseCustomObjectComponent } from '../../../src/services/scanners/data-metadata-scanner.js';
import { DependencyGraphBuilder } from '../../../src/dependencies/dependency-graph-builder.js';

describe('View override evidence', () => {
  for (const actions of [['View'], ['View', 'View'], ['Edit'], ['View', 'Edit']]) {
    it(`annotates only unambiguous View semantics: ${actions.join(',')}`, async () => {
      const root = await mkdtemp(path.join(tmpdir(), 'sd-override-evidence-'));
      const objectDir = path.join(root, 'Parcel__c');
      try {
        await mkdir(objectDir);
        await writeFile(
          path.join(objectDir, 'Parcel__c.object-meta.xml'),
          `<CustomObject>
          <label>Parcel</label><pluralLabel>Parcels</pluralLabel>
          ${actions
            .map(
              (action) =>
                `<actionOverrides><actionName>${action}</actionName><type>Flexipage</type><content>Parcel_Page</content></actionOverrides>`
            )
            .join('')}
          </CustomObject>`
        );
        const component = await parseCustomObjectComponent(objectDir);
        const builder = new DependencyGraphBuilder();
        builder.addComponent(component!);
        const result = builder.build();
        const edge = result.edges.find((item) => item.to === 'FlexiPage:Parcel_Page')!;
        expect(edge.source).to.equal('parser');
        expect(edge.relation).to.equal(actions.every((action) => action === 'View') ? 'view-override' : undefined);
        expect(result.graph.get('CustomObject:Parcel__c')!.has('FlexiPage:Parcel_Page')).to.equal(true);
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    });
  }
});
