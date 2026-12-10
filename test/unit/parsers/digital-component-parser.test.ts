import { expect } from 'chai';
import { describe, it } from 'mocha';
import { parseDigitalComponentDefinitions } from '../../../src/parsers/digital-component-parser.js';

describe('Digital Experience component definitions', () => {
  const parse = (component: unknown, type = 'sfdc_cms__view') =>
    parseDigitalComponentDefinitions(JSON.stringify({ type, contentBody: { component } }));

  for (const type of ['sfdc_cms__view', 'sfdc_cms__themeLayout'])
    it(`collects nested definitions in ${type} without interpreting attribute strings as components`, () => {
      expect(
        parse(
          {
            type: 'component',
            definition: 'c:root',
            children: [
              {
                type: 'region',
                children: [
                  { type: 'component', definition: 'pkg:child', attributes: { text: 'c:unrelated' } },
                  { type: 'component', definition: 'pkg:child' },
                ],
              },
            ],
          },
          type
        )
      ).to.deep.equal(['c:root', 'pkg:child']);
    });

  for (const node of [
    null,
    {},
    { type: 'component' },
    { type: 'component', definition: '../Bad' },
    { type: 'component', definition: 'c:Valid', children: {} },
    { type: 'component', definition: 'c:Valid', children: [null] },
  ])
    it(`rejects malformed structural references ${JSON.stringify(node)}`, () => {
      expect(() => parse(node)).to.throw();
    });

  it('does not infer structural links from other content kinds or absent component trees', () => {
    expect(parse({ type: 'component', definition: 'c:Other' }, 'sfdc_cms__theme')).to.deep.equal([]);
    expect(parse(undefined)).to.deep.equal([]);
  });
});
