import { mkdtemp, mkdir, writeFile, readFile, rm, unlink } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { expect } from 'chai';
import { describe, it, beforeEach, afterEach } from 'mocha';
import { readDigitalContentSnapshot, digitalContentDigest } from '../../../src/utils/digital-content-snapshot.js';
import { scanDigitalExperiences } from '../../../src/services/scanners/digital-experience-scanner.js';
import { createNativePageValidator } from '../../../src/deployment/native-page-validation.js';
import { nativePageArtifacts } from '../../../src/deployment/native-page-artifacts.js';
import { isSelfContainedDigitalCss } from '../../../src/parsers/digital-styles-parser.js';

describe('Native Digital Experience stylesheet payloads', () => {
  let root: string;
  let descriptor: string;
  let cssFile: string;
  const css = 'body { margin: 0; }';
  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'native-styles-'));
    const workspace = path.join(root, 'digitalExperiences/site/Portal');
    const directory = path.join(workspace, 'sfdc_cms__styles/styles_css');
    await mkdir(directory, { recursive: true });
    descriptor = path.join(directory, '_meta.json');
    cssFile = path.join(directory, 'styles.css');
    await writeFile(
      path.join(workspace, 'Portal.digitalExperience-meta.xml'),
      '<DigitalExperienceBundle><label>Portal</label></DigitalExperienceBundle>'
    );
    await writeFile(descriptor, JSON.stringify({ apiName: 'styles_css', type: 'sfdc_cms__styles', path: '' }));
    await writeFile(
      path.join(directory, 'content.json'),
      JSON.stringify({
        type: 'sfdc_cms__styles',
        title: 'styles.css',
        urlName: 'styles-css',
        contentBody: {
          'sfdc_cms:media': {
            source: { type: 'file', ref: '0sN000000000001', size: Buffer.byteLength(css), mimeType: 'text/css' },
          },
        },
      })
    );
    await writeFile(cssFile, css);
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('admits a complete self-contained stylesheet and binds evidence to its bytes', async () => {
    const errors: string[] = [];
    const components = await scanDigitalExperiences(root, errors, () => false);
    expect(errors).to.deep.equal([]);
    expect(components.find((c) => c.type === 'DigitalExperience')?.facts).to.deep.equal({
      kind: 'digital-content',
      isNativeValidationSupported: true,
    });
    const before = digitalContentDigest(await readDigitalContentSnapshot(descriptor));
    await writeFile(cssFile, css.replace('0', '1'));
    expect(digitalContentDigest(await readDigitalContentSnapshot(descriptor))).not.to.equal(before);
  });

  it('rejects a missing CSS payload even though Salesforce checkOnly can accept it', async () => {
    await unlink(cssFile);
    let failure: unknown;
    try {
      await readDigitalContentSnapshot(descriptor);
    } catch (error) {
      failure = error;
    }
    expect(failure).to.be.instanceOf(Error);
    const components = await scanDigitalExperiences(root, [], () => false);
    expect(components.find((c) => c.type === 'DigitalExperience')?.sourceDigest).to.equal(undefined);
  });

  it('copies the actual CSS bytes into native validation and refuses a missing payload', async () => {
    const snapshot = await readDigitalContentSnapshot(descriptor);
    const nodeId = 'DigitalExperience:site/Portal.sfdc_cms__styles/styles_css';
    const target = { orgId: '00D000000000001AAA', principal: '005000000000001AAA', apiVersion: '67.0' };
    const validate = createNativePageValidator(async (args) => {
      const source = path.join(
        args[args.indexOf('--source-dir') + 1],
        'main/default/digitalExperiences/site/Portal/sfdc_cms__styles/styles_css/styles.css'
      );
      expect(await readFile(source, 'utf8')).to.equal(css);
      return JSON.stringify({
        status: 0,
        result: {
          id: 'job',
          status: 'Succeeded',
          done: true,
          checkOnly: true,
          createdBy: target.principal,
          numberComponentErrors: 0,
          details: {
            componentSuccesses: [
              { fullName: 'site/Portal', componentType: 'DigitalExperienceBundle', created: false, success: true },
              {
                fullName: nodeId.slice('DigitalExperience:'.length),
                componentType: 'DigitalExperience',
                created: false,
                success: true,
              },
            ],
          },
        },
      });
    });
    expect(
      (await validate([{ nodeId, xml: snapshot.descriptor, digitalContent: snapshot }], 'org', target)).succeeded
    ).to.equal(true);
    expect(() =>
      nativePageArtifacts(
        {
          nodeId,
          xml: snapshot.descriptor,
          digitalContent: { content: snapshot.content, workspaceXml: snapshot.workspaceXml },
        },
        'a'.repeat(24)
      )
    ).to.throw('requires its CSS payload');
    expect(() =>
      nativePageArtifacts(
        {
          nodeId,
          xml: snapshot.descriptor,
          digitalContent: { ...snapshot, stylesheet: { fileName: '../escape.css', content: css } },
        },
        'a'.repeat(24)
      )
    ).to.throw('resource identity');
  });

  it('rejects extra resources and mismatched payload sizes', async () => {
    await writeFile(cssFile, css + ' ');
    let failure: unknown;
    try {
      await readDigitalContentSnapshot(descriptor);
    } catch (error) {
      failure = error;
    }
    expect(failure).to.be.instanceOf(Error);
    await writeFile(cssFile, css);
    await writeFile(path.join(path.dirname(cssFile), 'extra.css'), css);
    failure = undefined;
    try {
      await readDigitalContentSnapshot(descriptor);
    } catch (error) {
      failure = error;
    }
    expect(failure).to.be.instanceOf(Error);
  });

  for (const text of [
    '@import "other.css";',
    'body {background: url(image.png)}',
    'a {background: image-set("x.png" 1x)}',
    'a {--ref: "image.png"}',
    'a {background: u\\72l(image.png)}',
  ])
    it(`retains the guard for resource expressions: ${text}`, () => {
      expect(isSelfContainedDigitalCss(text)).to.equal(false);
    });

  it('ignores comments without treating commented imports as dependencies', () => {
    expect(isSelfContainedDigitalCss('/* @import "unused.css"; */ @media print { body { margin: 0; } }')).to.equal(
      true
    );
  });
});
