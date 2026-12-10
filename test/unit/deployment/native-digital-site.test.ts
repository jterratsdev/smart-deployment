import { expect } from 'chai';
import path from 'node:path';
import { describe, it } from 'mocha';
import { supportsNativeDigitalSite } from '../../../src/parsers/digital-site-parser.js';
import { nativeDigitalContentIdentity } from '../../../src/utils/native-digital-content-identity.js';
import { nativePageArtifacts } from '../../../src/deployment/native-page-artifacts.js';

describe('Native Digital Experience site settings', () => {
  const descriptor = { apiName: 'Portal', type: 'sfdc_cms__site', path: '' };
  const content = {
    type: descriptor.type,
    title: 'Portal',
    contentBody: {
      authenticationType: 'AUTHENTICATED',
      geoBotsAllowed: false,
    },
  };
  const supports = (body: unknown, meta: unknown = descriptor) =>
    supportsNativeDigitalSite(JSON.stringify(meta), JSON.stringify({ ...content, contentBody: body }));

  for (const authenticationType of ['AUTHENTICATED', 'AUTHENTICATED_WITH_PUBLIC_ACCESS_ENABLED', 'UNAUTHENTICATED'])
    it(`admits ${authenticationType} for native verification`, () => {
      expect(supports({ authenticationType, geoBotsAllowed: true })).to.equal(true);
    });

  for (const body of [
    null,
    {},
    { authenticationType: 'UNKNOWN' },
    { ...content.contentBody, geoBotsAllowed: 'false' },
    { ...content.contentBody, webApp: 'c__External' },
    { ...content.contentBody, futureReference: 'Other' },
  ])
    it(`keeps unsupported site settings guarded: ${JSON.stringify(body)}`, () => {
      expect(supports(body)).to.equal(false);
    });

  it('keeps descriptor parents and unknown metadata fields guarded', () => {
    expect(supports(content.contentBody, { ...descriptor, parent: 'Other' })).to.equal(false);
    expect(supports(content.contentBody, { ...descriptor, unknown: 'Other' })).to.equal(false);
  });

  it('uses one identity boundary for source snapshot and native artifact placement', () => {
    const name = 'site/Portal.sfdc_cms__site/Portal';
    expect(nativeDigitalContentIdentity(name)).to.deep.equal({
      workspace: 'site/Portal',
      contentType: 'sfdc_cms__site',
      apiName: 'Portal',
    });
    const artifacts = nativePageArtifacts(
      {
        nodeId: `DigitalExperience:${name}`,
        xml: JSON.stringify(descriptor),
        digitalContent: { content: JSON.stringify(content), workspaceXml: '<DigitalExperienceBundle/>' },
      },
      'a'.repeat(24)
    );
    expect(artifacts.map((a) => a.relativePath.split(path.sep).join('/'))).to.have.members([
      'main/default/digitalExperiences/site/Portal/Portal.digitalExperience-meta.xml',
      'main/default/digitalExperiences/site/Portal/sfdc_cms__site/Portal/_meta.json',
      'main/default/digitalExperiences/site/Portal/sfdc_cms__site/Portal/content.json',
    ]);
    for (const bad of [
      'general/Portal.sfdc_cms__site/Portal',
      'site/Portal.sfdc_cms__unknown/Portal',
      'site/Portal.sfdc_cms__site/../Other',
    ])
      expect(nativeDigitalContentIdentity(bad)).to.equal(undefined);
  });
});
