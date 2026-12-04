import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { expect } from 'chai';
import { describe, it } from 'mocha';
import { scanAdditionalMetadata } from '../../../src/services/scanners/additional-metadata-scanner.js';

describe('Embedded service config source discovery', () => {
  for (const suffix of ['EmbeddedServiceConfig', 'embeddedServiceConfig']) {
    it(`recognizes ${suffix} suffix without changing the member or its site dependency`, async () => {
      const root = await mkdtemp(path.join(os.tmpdir(), 'embedded-config-'));
      try {
        const directory = path.join(root, 'EmbeddedServiceConfig');
        await mkdir(directory);
        const file = path.join(directory, `Support.${suffix}-meta.xml`);
        await writeFile(file, '<EmbeddedServiceConfig><site>SupportSite</site></EmbeddedServiceConfig>');
        const errors: string[] = [];
        const components = await scanAdditionalMetadata(root, errors, () => false);
        expect(errors).to.deep.equal([]);
        expect(components).to.have.length(1);
        expect(components[0]).to.include({ name: 'Support', type: 'EmbeddedServiceConfig', filePath: file });
        expect([...components[0].dependencies]).to.deep.equal(['CustomSite:SupportSite']);
        expect(await scanAdditionalMetadata(root, [], (candidate) => candidate === file)).to.deep.equal([]);
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    });
  }
});
