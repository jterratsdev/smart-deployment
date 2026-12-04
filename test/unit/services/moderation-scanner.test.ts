import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect } from 'chai';
import { afterEach, beforeEach, describe, it } from 'mocha';
import { scanAdditionalMetadata } from '../../../src/services/scanners/additional-metadata-scanner.js';
import { WaveManifestService } from '../../../src/deployment/wave-manifest-service.js';

describe('Experience moderation inventory', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'sd-moderation-'));
    await Promise.all(['moderation', 'userCriteria'].map((dir) => mkdir(path.join(root, dir))));
  });
  afterEach(async () => rm(root, { recursive: true, force: true }));

  it('keeps site-qualified identities, inactive rules and hard prerequisites without treating raw moderation fields as schema fields', async () => {
    const fixtures = new Map([
      [
        'moderation/My Site.Words.keywords-meta.xml',
        '<KeywordList><masterLabel>Words</masterLabel><keywords><keyword>example</keyword></keywords></KeywordList>',
      ],
      [
        'userCriteria/My Site.Members.userCriteria-meta.xml',
        '<UserCriteria><masterLabel>Members</masterLabel><profiles>Customer Profile</profiles><profiles>Partner Profile</profiles><userTypes>Customer</userTypes></UserCriteria>',
      ],
      [
        'moderation/My Site.Review.rule-meta.xml',
        '<ModerationRule><masterLabel>Review</masterLabel><active>false</active><action>Review</action><entitiesAndFields><entityName>FeedItem</entityName><fieldName>RawBody</fieldName><keywordList>My Site.Words</keywordList></entitiesAndFields><entitiesAndFields><entityName>FeedComment</entityName><fieldName>RawCommentBody</fieldName><keywordList>Other.Words</keywordList></entitiesAndFields><userCriteria>My Site.Members</userCriteria><userCriteria>Other.Members</userCriteria></ModerationRule>',
      ],
    ]);
    await Promise.all([...fixtures].map(([file, xml]) => writeFile(path.join(root, file), xml)));
    const errors: string[] = [];
    const components = await scanAdditionalMetadata(root, errors, () => false);
    expect(errors).to.deep.equal([]);
    const byType = new Map<string, (typeof components)[number]>(components.map((c) => [c.type, c]));
    expect([...byType.keys()]).to.have.members(['KeywordList', 'UserCriteria', 'ModerationRule']);
    expect([...byType.get('KeywordList')!.dependencies]).to.deep.equal(['Network:My Site']);
    expect([...byType.get('UserCriteria')!.dependencies]).to.have.members([
      'Network:My Site',
      'Profile:Customer Profile',
      'Profile:Partner Profile',
    ]);
    expect([...byType.get('ModerationRule')!.dependencies]).to.have.members([
      'Network:My Site',
      'KeywordList:My Site.Words',
      'KeywordList:Other.Words',
      'UserCriteria:My Site.Members',
      'UserCriteria:Other.Members',
    ]);
    await Promise.all(
      components.map(async (c) => {
        expect(c.dependencyDetails?.every((d) => d.kind === 'hard')).to.equal(true);
        expect(await readFile(c.filePath, 'utf8')).to.equal(fixtures.get(path.relative(root, c.filePath)));
      })
    );
    const componentMap = new Map(components.map((c) => [`${c.type}:${c.name}`, c]));
    const manifest = await new WaveManifestService().generateManifest({
      baseDir: root,
      waveNumber: 1,
      components: [...componentMap.keys()],
      componentMap,
      apiVersion: '67.0',
    });
    const xml = await readFile(manifest, 'utf8');
    for (const c of components)
      expect(xml).to.include(`<name>${c.type}</name>`).and.include(`<members>${c.name}</members>`);
  });

  it('rejects malformed definitions and honors ignored files', async () => {
    const invalid = [
      '<Other/>',
      '<ModerationRule><masterLabel>Bad</masterLabel><active>false</active></ModerationRule>',
      '<ModerationRule><masterLabel>Bad</masterLabel><action>Block</action><active>maybe</active></ModerationRule>',
      '<ModerationRule><masterLabel>Bad</masterLabel><action>Block</action><active>true</active><userCriteria><name>Bad</name></userCriteria></ModerationRule>',
      '<ModerationRule><masterLabel>Bad</masterLabel><action>Block</action><active>true</active><entitiesAndFields><entityName>FeedItem</entityName><keywordList>A</keywordList><keywordList>B</keywordList></entitiesAndFields></ModerationRule>',
      '<ModerationRule/><ModerationRule/>',
    ];
    await Promise.all(
      invalid.map((xml, i) => writeFile(path.join(root, 'moderation', `Site.Bad${i}.rule-meta.xml`), xml))
    );
    await writeFile(path.join(root, 'moderation', 'Site.Ignore.rule-meta.xml'), '<Other/>');
    const errors: string[] = [];
    expect(await scanAdditionalMetadata(root, errors, (file) => file.includes('Ignore'))).to.deep.equal([]);
    expect(errors).to.have.length(invalid.length);
  });
});
