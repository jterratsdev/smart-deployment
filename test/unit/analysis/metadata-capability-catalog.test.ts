import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Logger, SchemaValidator } from '@salesforce/core';
import { expect } from 'chai';
import { describe, it } from 'mocha';
import ts from 'typescript';
import {
  buildMetadataCapabilityCatalog,
  renderMetadataCapabilitySupport,
} from '../../../src/analysis/metadata-capability-catalog.js';
import { metadataCapabilityRegistry } from '../../../src/analysis/metadata-capability-registry.js';

const repositoryFile = (name: string): URL => new URL(`../../../${name}`, import.meta.url);

describe('versioned capability catalog', () => {
  it('keeps generated machine and human evidence views in sync with the registry', async () => {
    const catalog = buildMetadataCapabilityCatalog();
    expect(catalog.schemaVersion).to.equal('1.0');
    expect(JSON.parse(await readFile(repositoryFile('docs/metadata-capability-catalog.json'), 'utf8'))).to.deep.equal(
      catalog
    );
    expect(await readFile(repositoryFile('docs/metadata-capability-support.md'), 'utf8')).to.equal(
      renderMetadataCapabilitySupport(catalog)
    );
    expect(renderMetadataCapabilitySupport(catalog)).to.include('does not prove deployment');
  });

  it('validates generated catalog payloads and rejects incompatible or malformed entries', () => {
    const validator = new SchemaValidator(
      new Logger({ name: 'CapabilityCatalogSchema', useMemoryLogger: true }),
      fileURLToPath(repositoryFile('docs/metadata-capability-catalog.schema.json'))
    );
    const validate = (value: unknown): void => {
      validator.validateSync(JSON.parse(JSON.stringify(value)) as Parameters<SchemaValidator['validateSync']>[0]);
    };
    const catalog = buildMetadataCapabilityCatalog();
    expect(() => validate(catalog)).not.to.throw();
    expect(() => validate({ ...catalog, schemaVersion: '2.0' })).to.throw();
    expect(() =>
      validate({ ...catalog, entries: [{ ...catalog.entries[0], deploymentChannel: 'invented' }] })
    ).to.throw();
    expect(() => validate({ ...catalog, entries: [{ catalogKey: 'missing-fields' }] })).to.throw();
  });

  it('covers every declared metadata type without inferring full support', async () => {
    const source = ts.createSourceFile(
      'metadata.ts',
      await readFile(repositoryFile('src/types/metadata.ts'), 'utf8'),
      ts.ScriptTarget.Latest
    );
    const declaration = source.statements.find(
      (node): node is ts.TypeAliasDeclaration => ts.isTypeAliasDeclaration(node) && node.name.text === 'MetadataType'
    );
    expect(declaration).not.to.equal(undefined);
    if (!declaration || !ts.isUnionTypeNode(declaration.type)) throw new Error('MetadataType must be a union');
    const missing = declaration.type.types.flatMap((node) => {
      if (!ts.isLiteralTypeNode(node) || !ts.isStringLiteral(node.literal))
        throw new Error('MetadataType must use string literals');
      return metadataCapabilityRegistry.resolve(node.literal.text, '67.0') ? [] : [node.literal.text];
    });
    expect(missing).to.deep.equal([]);
    expect(metadataCapabilityRegistry.resolve('UncataloguedType', '67.0')).to.equal(undefined);
  });

  it('publishes schema compatibility independently of API version and keeps evidence references valid', async () => {
    const schema = JSON.parse(
      await readFile(repositoryFile('docs/metadata-capability-catalog.schema.json'), 'utf8')
    ) as {
      properties: { schemaVersion: { const: string }; entries: { items: { required: string[] } } };
    };
    const catalog = buildMetadataCapabilityCatalog();
    expect(schema.properties.schemaVersion.const).to.equal(catalog.schemaVersion);
    for (const entry of catalog.entries) {
      expect(Object.keys(entry).sort()).to.deep.equal([...schema.properties.entries.items.required].sort());
      const sources = new Set(entry.evidenceSources.map((source) => source.id));
      for (const capability of Object.values(entry.capabilities)) {
        for (const reference of capability.evidence) expect(sources.has(reference.sourceId)).to.equal(true);
      }
    }
  });
});
