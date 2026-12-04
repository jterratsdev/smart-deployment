import { expect } from 'chai';
import { describe, it } from 'mocha';
import { parseModerationMetadata } from '../../../src/parsers/moderation-parser.js';
import { WaveBuilder } from '../../../src/waves/wave-builder.js';

describe('Moderation metadata prerequisites', () => {
  it('orders rules after their site, member criteria and keywords', () => {
    const graph = new Map([
      ['Network:Site', new Set<string>()],
      ['Profile:Members', new Set<string>()],
      [
        'KeywordList:Site.Words',
        parseModerationMetadata(
          'KeywordList',
          'Site.Words',
          '<KeywordList><masterLabel>Words</masterLabel></KeywordList>'
        ),
      ],
      [
        'UserCriteria:Site.Members',
        parseModerationMetadata(
          'UserCriteria',
          'Site.Members',
          '<UserCriteria><masterLabel>Members</masterLabel><profiles>Members</profiles></UserCriteria>'
        ),
      ],
      [
        'ModerationRule:Site.Rule',
        parseModerationMetadata(
          'ModerationRule',
          'Site.Rule',
          '<ModerationRule><masterLabel>Rule</masterLabel><action>Block</action><active>1</active><entitiesAndFields><entityName>FeedItem</entityName><keywordList>Site.Words</keywordList></entitiesAndFields><userCriteria>Site.Members</userCriteria></ModerationRule>'
        ),
      ],
    ]);
    const builder = new WaveBuilder();
    const result = builder.generateWaves(graph);
    for (const [source, targets] of graph)
      for (const target of targets)
        expect(builder.getComponentWave(result, source)).to.be.greaterThan(builder.getComponentWave(result, target)!);
  });

  it('preserves dotted site names and rate rules without keyword criteria', () => {
    const refs = parseModerationMetadata(
      'ModerationRule',
      'My.Site.Rate',
      '<ModerationRule><masterLabel>Rate</masterLabel><action>FreezeAndNotify</action><active>0</active><type>Rate</type><actionLimit>10</actionLimit><entitiesAndFields><entityName>FeedComment</entityName></entitiesAndFields></ModerationRule>'
    );
    expect([...refs]).to.deep.equal(['Network:My.Site']);
  });

  it('rejects malformed XML, unqualified names and invalid required labels or profile references', () => {
    expect(() => parseModerationMetadata('UserCriteria', 'Site.Members', '<UserCriteria>')).to.throw('Invalid');
    for (const name of ['Members', '.Members', 'Site.'])
      expect(() =>
        parseModerationMetadata('UserCriteria', name, '<UserCriteria><masterLabel>Members</masterLabel></UserCriteria>')
      ).to.throw('site-qualified');
    for (const content of [
      '',
      '<masterLabel/>',
      '<masterLabel>A</masterLabel><masterLabel>B</masterLabel>',
      '<masterLabel>A</masterLabel><profiles><name>Invalid</name></profiles>',
    ])
      expect(() =>
        parseModerationMetadata('UserCriteria', 'Site.Members', `<UserCriteria>${content}</UserCriteria>`)
      ).to.throw();
  });

  it('rejects scalar or incomplete moderation selectors', () => {
    for (const selector of [
      'bad',
      '<fieldName>RawBody</fieldName>',
      '<entityName>FeedItem</entityName><fieldName>A</fieldName><fieldName>B</fieldName>',
    ])
      expect(() =>
        parseModerationMetadata(
          'ModerationRule',
          'Site.Rule',
          `<ModerationRule><masterLabel>Rule</masterLabel><action>Flag</action><active>true</active><entitiesAndFields>${selector}</entitiesAndFields></ModerationRule>`
        )
      ).to.throw();
  });
});
