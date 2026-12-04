import { mkdtemp, writeFile, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { expect } from 'chai';
import { afterEach, describe, it } from 'mocha';
import { parseAuraComponent } from '../../../src/services/scanners/code-metadata-scanner.js';
import { resolveLocalComponentReferences } from '../../../src/services/scanners/local-component-reference-resolver.js';
import type { MetadataComponent } from '../../../src/types/metadata.js';

describe('Aura child component identity', () => {
  const roots: string[] = [];
  afterEach(async () => Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))));

  async function parent(markup: string): Promise<MetadataComponent> {
    const root = await mkdtemp(join(tmpdir(), 'aura-child-'));
    roots.push(root);
    const file = join(root, `${basename(root)}.cmp`);
    await writeFile(file, markup);
    return (await parseAuraComponent(root, {
      fileExists: async (candidate) => candidate === file,
      shouldIgnore: () => false,
      readFile,
      errors: [],
    }))!;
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

  it('binds child tags to the scanned Aura or LWC bundle rather than assuming Aura or guessing from case', async () => {
    const original = await parent(
      '<aura:component><c:intranetLayout/><c:LowerAura/><c:UpperLwc></c:UpperLwc></aura:component>'
    );
    const [resolved] = resolveLocalComponentReferences([
      original,
      bundle('LightningComponentBundle', 'intranetLayout'),
      bundle('AuraDefinitionBundle', 'LowerAura'),
      bundle('LightningComponentBundle', 'UpperLwc'),
    ]);
    expect([...resolved.dependencies]).to.have.members([
      'LightningComponentBundle:intranetLayout',
      'AuraDefinitionBundle:LowerAura',
      'LightningComponentBundle:UpperLwc',
    ]);
    expect(resolved.dependencyDetails!.every((detail) => detail.kind === 'hard')).to.equal(true);
    expect([...original.dependencies]).to.have.members([
      'LightningComponent:c:intranetLayout',
      'LightningComponent:c:LowerAura',
      'LightningComponent:c:UpperLwc',
    ]);
  });

  it('keeps missing, ambiguous and differently cased children unresolved and namespaces external', async () => {
    const original = await parent('<aura:component><c:duplicate/><c:ignored/><c:lower/><pkg:widget/></aura:component>');
    const [resolved] = resolveLocalComponentReferences([
      original,
      bundle('LightningComponentBundle', 'duplicate'),
      bundle('AuraDefinitionBundle', 'duplicate'),
      bundle('LightningComponentBundle', 'Lower'),
      bundle('LightningComponentBundle', 'widget'),
    ]);
    expect([...resolved.dependencies]).to.have.members([
      'LightningComponent:c:duplicate',
      'LightningComponent:c:ignored',
      'LightningComponent:c:lower',
      'pkg:widget',
    ]);
    expect(
      resolved.dependencyDetails!.find((detail) => detail.nodeId === 'LightningComponent:c:duplicate')!.reason
    ).to.include('ambiguous');
  });

  it('never rebinds Aura inheritance, interfaces or events to an LWC with the same name', async () => {
    const original = await parent(
      '<aura:component extends="c:Base" implements="c:Contract"><aura:registerEvent name="update" type="c:Changed"/><c:Base/></aura:component>'
    );
    const [resolved] = resolveLocalComponentReferences([
      original,
      bundle('LightningComponentBundle', 'Base'),
      bundle('LightningComponentBundle', 'Contract'),
      bundle('LightningComponentBundle', 'Changed'),
    ]);
    expect([...resolved.dependencies]).to.have.members([
      'AuraDefinitionBundle:Base',
      'AuraDefinitionBundle:Contract',
      'AuraDefinitionBundle:Changed',
      'LightningComponentBundle:Base',
    ]);
  });
});
