import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect } from 'chai';
import { describe, it } from 'mocha';
import { MetadataScannerService } from '../../../src/services/metadata-scanner-service.js';

describe('FlexiPage inventory integration', () => {
  it('binds across packages after forceignore filtering and resolves Record context', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'sd-ui-inventory-'));
    const write = async (relative: string, content: string): Promise<void> => {
      const file = path.join(root, relative);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, content);
    };
    try {
      await write(
        'sfdx-project.json',
        JSON.stringify({
          sourceApiVersion: '68.0',
          packageDirectories: [{ path: 'pages', default: true }, { path: 'bundles' }],
        })
      );
      await write('.forceignore', '**/ignoredAura/**\n');
      await write('bundles/main/default/aura/lowerAura/lowerAura.cmp', '<aura:component/>');
      await write('bundles/main/default/aura/ignoredAura/ignoredAura.cmp', '<aura:component/>');
      await write(
        'bundles/main/default/lwc/UpperLwc/UpperLwc.js',
        "import { LightningElement } from 'lwc'; export default class UpperLwc extends LightningElement {}"
      );
      await write(
        'pages/main/default/flexipages/CasePage.flexipage-meta.xml',
        `<FlexiPage>
        <masterLabel>Case</masterLabel><sobjectType>Case</sobjectType><type>RecordPage</type>
        <flexiPageRegions><name>main</name><type>Region</type>
        ${['c:lowerAura', 'c:UpperLwc', 'c:ignoredAura', 'vendor:unknown']
          .map(
            (name) =>
              `<itemInstances><componentInstance><componentName>${name}</componentName></componentInstance></itemInstances>`
          )
          .join('')}
        <itemInstances><fieldInstance><fieldItem>Record.OwnerId</fieldItem></fieldInstance></itemInstances>
        </flexiPageRegions></FlexiPage>`
      );
      const scan = await new MetadataScannerService().scan({ sourcePath: root });
      expect(scan.errors).to.deep.equal([]);
      const deps = scan.dependencyResult.graph.get('FlexiPage:CasePage')!;
      for (const id of [
        'AuraDefinitionBundle:lowerAura',
        'LightningComponentBundle:UpperLwc',
        'CustomObject:Case',
        'CustomField:Case.OwnerId',
        'LightningComponent:c:ignoredAura',
        'vendor:unknown',
      ]) {
        expect(deps.has(id), id).to.equal(true);
      }
      expect(deps.has('CustomObject:Record')).to.equal(false);
      expect(scan.dependencyResult.components.has('AuraDefinitionBundle:ignoredAura')).to.equal(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
