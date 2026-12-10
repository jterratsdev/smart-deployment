import { expect } from 'chai';
import { describe, it } from 'mocha';
import { parseDigitalRoute, supportsNativeDigitalRoute } from '../../../src/parsers/digital-route-parser.js';

describe('Digital Experience route facts', () => {
  const descriptor = JSON.stringify({ type: 'sfdc_cms__route', apiName: 'Home', path: '' });
  const body = {
    activeViewId: 'home',
    configurationTags: [],
    pageAccess: 'UseParent',
    routeType: 'home',
    urlPrefix: '',
  };
  const content = (value: unknown) => JSON.stringify({ type: 'sfdc_cms__route', title: 'Home', contentBody: value });
  it('extracts an explicit view identity and accepts scalar route settings for native validation', () => {
    expect(parseDigitalRoute(content(body))).to.deep.equal({ view: 'home', isNativeValidationSupported: true });
    expect(
      supportsNativeDigitalRoute(descriptor, content({ ...body, configurationTags: ['allow-in-static-site'] }))
    ).to.equal(true);
  });
  for (const change of [
    { futureReference: 'Other' },
    { pageAccess: ['Public'] },
    { pageAccess: 'UNKNOWN' },
    { configurationTags: [{}] },
    { urlPrefix: 3 },
  ])
    it(`keeps unknown configuration guarded: ${JSON.stringify(change)}`, () => {
      expect(parseDigitalRoute(content({ ...body, ...change }))).to.deep.equal({
        view: 'home',
        isNativeValidationSupported: false,
      });
    });
  for (const activeViewId of ['', '../Other', 'site/Other.view', null])
    it(`rejects malformed view links ${String(activeViewId)}`, () => {
      expect(() => parseDigitalRoute(content({ ...body, activeViewId }))).to.throw('activeViewId');
    });
  it('keeps descriptor parents guarded and does not interpret other content kinds', () => {
    expect(
      supportsNativeDigitalRoute(
        JSON.stringify({ type: 'sfdc_cms__route', apiName: 'Home', path: '', parent: 'Other' }),
        content(body)
      )
    ).to.equal(false);
    expect(parseDigitalRoute(JSON.stringify({ type: 'sfdc_cms__site' }))).to.equal(undefined);
  });
});
