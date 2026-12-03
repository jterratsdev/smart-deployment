import { expect } from 'chai';
import { describe, it } from 'mocha';
import { parseExperienceResource } from '../../../src/parsers/experience-resource-parser.js';

describe('ExperienceBundle resource facts', () => {
  it('retains theme layouts, nested components and attributes without interpreting attribute content', () => {
    const attributes = {
      componentName: 'c:notAReference',
      type: 'component',
      id: 'not-an-identity',
      regions: 'free text',
      flowName: 'Checkout',
    };
    const facts = parseExperienceResource(
      JSON.stringify({
        type: 'theme',
        id: 'theme-id',
        activeBrandingSetId: 'branding-id',
        layouts: { Default: 'view-id' },
        views: [
          {
            type: 'view',
            id: 'view-id',
            componentName: 'siteforce:layout',
            regions: [
              {
                type: 'region',
                id: 'region-id',
                components: [
                  { type: 'component', id: 'component-id', componentName: 'c:card', componentAttributes: attributes },
                ],
              },
            ],
          },
        ],
      })
    );
    expect(facts.identities).to.deep.equal([
      { id: 'theme-id', type: 'theme' },
      { id: 'view-id', type: 'view' },
      { id: 'region-id', type: 'region' },
      { id: 'component-id', type: 'component' },
    ]);
    expect(facts.components).to.deep.equal([
      { name: 'siteforce:layout', attributes: {} },
      { name: 'c:card', attributes },
    ]);
    expect(facts.links).to.deep.equal([
      { field: 'activeBrandingSetId', target: 'branding-id' },
      { field: 'layouts', target: 'view-id' },
    ]);
  });

  it('retains route and site links while allowing documented empty optional references', () => {
    expect(
      parseExperienceResource(
        JSON.stringify({ type: 'route', id: 'route-id', appPageId: 'app-id', activeViewId: 'view-id' })
      ).links
    ).to.deep.equal([
      { field: 'activeViewId', target: 'view-id' },
      { field: 'appPageId', target: 'app-id' },
    ]);
    expect(
      parseExperienceResource(
        JSON.stringify({ type: 'site', mainAppPageId: 'app-id', loginAppPageId: '', selfRegistrationRouteId: null })
      ).links
    ).to.deep.equal([{ field: 'mainAppPageId', target: 'app-id' }]);
    expect(
      parseExperienceResource(
        JSON.stringify({
          type: 'languageContainer',
          languages: [{ type: 'language', id: 'es-id', fallbackLanguageId: null }],
        })
      ).identities
    ).to.deep.equal([{ id: 'es-id', type: 'language' }]);
  });

  it('rejects malformed, unsupported or structurally incomplete resources', () => {
    for (const content of [
      '{',
      'null',
      '[]',
      '{}',
      '{"type":"unknown"}',
      '{"type":"view"}',
      '{"type":"view","componentName":"invalid"}',
      '{"type":"theme","views":{}}',
      '{"type":"theme","views":[{"type":"component"}]}',
      '{"type":"route","appPageId":12}',
      '{"type":"view","componentName":"c:card","componentAttributes":[]}',
    ])
      expect(() => parseExperienceResource(content), content).to.throw();
  });
});
