import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect } from 'chai';
import { afterEach, describe, it } from 'mocha';
import { parseFlexiPageComponent } from '../../../src/services/scanners/experience-metadata-scanner.js';
import { resolveFlexiPageComponentReferences } from '../../../src/services/scanners/flexipage-reference-resolver.js';
import type { MetadataComponent } from '../../../src/types/metadata.js';

describe('FlexiPage reference identities', () => {
  const roots: string[] = [];
  afterEach(async () => Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))));

  async function page(items: string, context = ''): Promise<MetadataComponent> {
    const root = await mkdtemp(join(tmpdir(), 'flexipage-reference-'));
    roots.push(root);
    const file = join(root, 'Example.flexipage-meta.xml');
    await writeFile(
      file,
      `<FlexiPage><masterLabel>Example</masterLabel><type>RecordPage</type>${context}<flexiPageRegions><name>main</name><type>Region</type>${items}</flexiPageRegions></FlexiPage>`
    );
    return (await parseFlexiPageComponent(file))!;
  }

  function bundle(type: 'AuraDefinitionBundle' | 'LightningComponentBundle', name: string): MetadataComponent {
    return {
      type,
      name,
      filePath: `${type}/${name}`,
      dependencies: new Set(),
      dependents: new Set(),
      priorityBoost: 0,
    };
  }

  const component = (name: string): string =>
    `<itemInstances><componentInstance><componentName>${name}</componentName></componentInstance></itemInstances>`;
  const field = (name: string): string =>
    `<itemInstances><fieldInstance><fieldItem>${name}</fieldItem></fieldInstance></itemInstances>`;

  it('uses scanned inventory for lowercase Aura and uppercase LWC instead of casing', async () => {
    const original = await page(component('c:accDisplay') + component('UpperWidget'));
    const [resolved] = resolveFlexiPageComponentReferences([
      original,
      bundle('AuraDefinitionBundle', 'accDisplay'),
      bundle('LightningComponentBundle', 'UpperWidget'),
    ]);
    expect([...resolved.dependencies]).to.have.members([
      'AuraDefinitionBundle:accDisplay',
      'LightningComponentBundle:UpperWidget',
    ]);
    expect([...original.dependencies]).to.have.members([
      'LightningComponent:c:accDisplay',
      'LightningComponent:UpperWidget',
    ]);
    expect(resolved.dependencyDetails!.map((detail) => detail.nodeId)).to.have.members([...resolved.dependencies]);
  });

  it('keeps ambiguous and missing local references unresolved with reasons', async () => {
    const original = await page(component('c:duplicate') + component('c:absent'));
    const [resolved] = resolveFlexiPageComponentReferences([
      original,
      bundle('AuraDefinitionBundle', 'duplicate'),
      bundle('LightningComponentBundle', 'duplicate'),
    ]);
    expect([...resolved.dependencies]).to.have.members([
      'LightningComponent:c:duplicate',
      'LightningComponent:c:absent',
    ]);
    expect(resolved.dependencyDetails![0].reason).to.include('ambiguous');
    expect(resolved.dependencyDetails![1].reason).to.include('no Aura or LWC definition');
  });

  it('unions partial details with all declared dependencies while preserving provenance', async () => {
    const original = await page(component('c:card'), '<sobjectType>Account</sobjectType>');
    original.dependencyDetails = [
      {
        nodeId: 'LightningComponent:c:card',
        kind: 'soft',
        source: 'manual',
        confidence: 0.8,
        executionConstraint: 'runtime-only',
        reason: 'Reviewed component reference.',
      },
    ];
    const [resolved] = resolveFlexiPageComponentReferences([original, bundle('AuraDefinitionBundle', 'card')]);
    expect([...resolved.dependencies]).to.have.members(['AuraDefinitionBundle:card', 'CustomObject:Account']);
    expect(resolved.dependencyDetails!.find((detail) => detail.nodeId === 'CustomObject:Account')).to.include({
      kind: 'hard',
      source: 'parser',
    });
    const card = resolved.dependencyDetails!.find((detail) => detail.nodeId === 'AuraDefinitionBundle:card')!;
    expect(card).to.include({ kind: 'soft', source: 'manual', confidence: 0.8, executionConstraint: 'runtime-only' });
    expect(card.reason).to.include('Reviewed component reference.');
    expect(original.dependencyDetails).to.have.lengthOf(1);
    expect([...original.dependencies]).to.include('CustomObject:Account');
  });

  it('retains every namespaced reference without interpreting it as a local bundle', async () => {
    const names = [
      'unknown:widget',
      'force:recordDetail',
      'lightning:button',
      'flexipage:tabset',
      'runtime_sales_activities:activityPanel',
    ];
    const original = await page(names.map(component).join(''));
    const [resolved] = resolveFlexiPageComponentReferences([original, bundle('LightningComponentBundle', 'widget')]);
    expect([...resolved.dependencies]).to.have.members(names);
  });

  it('resolves Record.OwnerId against sobjectType while preserving explicit object fields', async () => {
    const parsed = await page(field('Record.OwnerId') + field('Contact.Email'), '<sobjectType>Case</sobjectType>');
    expect([...parsed.dependencies]).to.have.members([
      'CustomObject:Case',
      'CustomField:Case.OwnerId',
      'CustomObject:Contact',
      'CustomField:Contact.Email',
    ]);
    expect([...parsed.dependencies]).not.to.include('CustomObject:Record');
  });

  it('keeps Record fields without context unresolved instead of inventing an object', async () => {
    const parsed = await page(field('Record.OwnerId'));
    expect([...parsed.dependencies]).to.deep.equal(['FlexiPageField:Record.OwnerId']);
    expect(parsed.dependencyDetails![0].reason).to.include('sobjectType context');
  });

  it('does not guess field ownership across relationship paths', async () => {
    const parsed = await page(field('Record.Account.Name'), '<sobjectType>Contact</sobjectType>');
    expect([...parsed.dependencies]).to.have.members([
      'CustomObject:Contact',
      'FlexiPageField:Contact:Record.Account.Name',
    ]);
    expect(parsed.dependencyDetails!.find((detail) => detail.nodeId.startsWith('FlexiPageField:'))!.reason).to.include(
      'relationship schema'
    );
  });
});
