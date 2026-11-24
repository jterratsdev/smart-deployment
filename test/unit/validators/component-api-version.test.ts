import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { expect } from 'chai';
import { after, before, describe, it } from 'mocha';
import { validateComponentApiVersion } from '../../../src/validators/xml/xml-api-version-rules.js';
import { XmlMetadataValidator } from '../../../src/validators/xml-metadata-validator.js';

describe('component API version policy', () => {
  for (const version of ['25.0', '36.0', '39.0', '40.0', '61.0']) {
    it(`treats ${version} as advisory, without an automatic upgrade`, () => {
      const result = validateComponentApiVersion(version);
      expect(result.errors).to.deep.equal([]);
      expect(result.warnings).to.have.lengthOf(1);
      expect(result.warnings[0].suggestion).to.include('manual upgrade');
    });
  }

  it('accepts the tested baseline and advises verification for a newer version without downgrading it', () => {
    expect(validateComponentApiVersion('67')).to.deep.equal({ errors: [], warnings: [] });
    expect(validateComponentApiVersion('67.0')).to.deep.equal({ errors: [], warnings: [] });
    const newer = validateComponentApiVersion('68.0');
    expect(newer.errors).to.deep.equal([]);
    expect(newer.warnings[0].message).to.include('newer than tested');
    expect(newer.warnings[0].suggestion).to.include('does not change the declared version');
  });

  it('warns for an absent version without treating it as malformed', () => {
    const result = validateComponentApiVersion(undefined);
    expect(result.errors).to.deep.equal([]);
    expect(result.warnings[0].message).to.equal('No API version specified');
  });

  for (const version of ['', '0', '0.0', '-1', 'NaN', 'Infinity', '39junk', '39.5', '4e1', '9007199254740992']) {
    it(`blocks malformed declared version ${JSON.stringify(version)}`, () => {
      const result = validateComponentApiVersion(version);
      expect(result.errors).to.have.lengthOf(1);
      expect(result.errors[0]).to.include({ type: 'version', severity: 'error' });
      expect(result.warnings).to.deep.equal([]);
    });
  }
});

describe('component version XML integration', () => {
  let directory: string;
  before(async () => {
    directory = await fs.mkdtemp(path.join(tmpdir(), 'sd-component-version-'));
  });
  after(async () => fs.rm(directory, { recursive: true, force: true }));

  for (const [root, suffix] of [
    ['ApexClass', 'cls'],
    ['ApexTrigger', 'trigger'],
  ]) {
    it(`preserves ${root} source bytes and version while emitting advisory output`, async () => {
      const file = path.join(directory, `Legacy.${suffix}-meta.xml`);
      const xml = `<${root}><apiVersion>25.0</apiVersion><status>Active</status></${root}>`;
      await fs.writeFile(file, xml);
      const result = await new XmlMetadataValidator().validateFile(file);
      expect(result.isValid).to.equal(true);
      expect(result.errors).to.deep.equal([]);
      expect(result.warnings).to.have.lengthOf(1);
      expect(result.suggestions).to.deep.equal([]);
      expect(await fs.readFile(file, 'utf8')).to.equal(xml);
    });
  }

  it('distinguishes missing and explicitly empty API declarations', async () => {
    const file = path.join(directory, 'Empty.cls-meta.xml');
    await fs.writeFile(file, '<ApexClass><apiVersion/><status>Active</status></ApexClass>');
    const invalid = await new XmlMetadataValidator().validateFile(file);
    expect(invalid.isValid).to.equal(false);
    expect(invalid.errors[0].type).to.equal('version');
    await fs.writeFile(file, '<ApexClass><status>Active</status></ApexClass>');
    const missing = await new XmlMetadataValidator().validateFile(file);
    expect(missing.isValid).to.equal(true);
    expect(missing.warnings[0].message).to.equal('No API version specified');
  });

  it('retains schema blockers on an old component', async () => {
    const file = path.join(directory, 'MissingStatus.cls-meta.xml');
    await fs.writeFile(file, '<ApexClass><apiVersion>25.0</apiVersion></ApexClass>');
    const result = await new XmlMetadataValidator().validateFile(file);
    expect(result.isValid).to.equal(false);
    expect(result.errors.map((error) => error.type)).to.deep.equal(['schema']);
    expect(result.warnings).to.have.lengthOf(1);
  });
});
