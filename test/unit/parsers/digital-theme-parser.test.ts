import { expect } from 'chai';
import { describe, it } from 'mocha';
import { parseDigitalThemeLinks } from '../../../src/parsers/digital-theme-parser.js';

describe('Digital theme links', () => {
  const descriptor = { apiName: 'Default', type: 'sfdc_cms__theme', path: 'themes' };
  const body = {
    activeBrandingSetId: 'Brand',
    definitionName: 'byo',
    layouts: [{ layoutId: 'Header', layoutType: 'Inner' }],
  };
  const content = { type: descriptor.type, title: 'Default', contentBody: body };
  const parse = (meta: unknown, data: unknown) => parseDigitalThemeLinks(JSON.stringify(meta), JSON.stringify(data));

  it('extracts same-workspace API names without guessing from titles', () => {
    expect(parse(descriptor, content)).to.deep.equal(['sfdc_cms__brandingSet/Brand', 'sfdc_cms__themeLayout/Header']);
  });

  for (const change of [
    { activeBrandingSetId: '../Other' },
    { activeBrandingSetId: '' },
    { definitionName: 'custom' },
    { unknownReference: 'Other' },
    { layouts: [] },
    { layouts: [null] },
    { layouts: [{ layoutId: '../Other', layoutType: 'Inner' }] },
    { layouts: [{ layoutId: 'Header', layoutType: 'Unknown' }] },
    { layouts: [{ layoutId: 'Header', layoutType: 'Inner', otherReference: 'Other' }] },
    { layouts: [{ layoutId: 'Unavailable', layoutType: 'ServiceNotAvailable' }] },
  ])
    it(`retains the guard for unsupported body ${JSON.stringify(change)}`, () => {
      expect(parse(descriptor, { ...content, contentBody: { ...body, ...change } })).to.equal(undefined);
    });

  it('retains guards for descriptor parents, extra properties, and other content types', () => {
    expect(parse({ ...descriptor, parent: 'Other' }, content)).to.equal(undefined);
    expect(parse({ ...descriptor, extra: 'Other' }, content)).to.equal(undefined);
    expect(parse(descriptor, { ...content, extra: 'Other' })).to.equal(undefined);
    expect(parse(descriptor, { ...content, type: 'sfdc_cms__view' })).to.equal(undefined);
    expect(parse(null, content)).to.equal(undefined);
  });
});
