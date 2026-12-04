import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect } from 'chai';
import { afterEach, describe, it } from 'mocha';
import { parseVisualforceComponent } from '../../../src/services/scanners/experience-metadata-scanner.js';
import { buildExecutionProjection, resolvePlatformReferences } from '../../../src/dependencies/reference-resolution.js';

const now = '2026-12-04T12:00:00.000Z';
const symbols = ['VisualforceComponent:site:previewAsAdmin', 'VisualforceComponent:site:googleAnalyticsTracking'];

describe('Visualforce Sites platform contracts', () => {
  const roots: string[] = [];
  afterEach(async () => Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))));

  it('resolves standard Sites tags while preserving custom tags, controllers and the original source graph', async () => {
    const root = await mkdtemp(join(tmpdir(), 'vf-site-contract-'));
    roots.push(root);
    const file = join(root, 'Example.page');
    const xml =
      '<apex:page controller="SiteController"><site:previewAsAdmin/><site:googleAnalyticsTracking/><site:customTag/><c:googleAnalyticsTracking/><vendor:previewAsAdmin/></apex:page>';
    await writeFile(file, xml);
    const component = (await parseVisualforceComponent(file))!;
    const references = [...component.dependencies];
    expect(references).to.include.members(symbols);
    const graph = new Map([['VisualforcePage:Example', new Set(references)]]);
    const result = buildExecutionProjection(graph, resolvePlatformReferences(references, '67.0', now));
    expect([...result.graph.get('VisualforcePage:Example')!]).to.have.members([
      'ApexClass:SiteController',
      'VisualforceComponent:site:customTag',
      'VisualforceComponent:googleAnalyticsTracking',
      'VisualforceComponent:vendor:previewAsAdmin',
    ]);
    expect([...graph.get('VisualforcePage:Example')!]).to.deep.equal(references);
    expect(await readFile(file, 'utf8')).to.equal(xml);
  });

  it('does not resolve altered names, other metadata types or unqualified names', () => {
    const invalid = [
      'VisualforceComponent:site:previewAsadmin',
      'VisualforceComponent:site:googleAnalyticsTrackingCustom',
      'AuraDefinitionBundle:site:previewAsAdmin',
      'VisualforceComponent:previewAsAdmin',
      'site:previewAsAdmin',
    ];
    expect(resolvePlatformReferences(invalid, '67.0', now).observations).to.deep.equal([]);
    expect(resolvePlatformReferences(symbols, '60.0', now).observations).to.deep.equal([]);
  });

  it('preserves included definitions and unrelated site prerequisites', () => {
    const graph = new Map([
      ['VisualforcePage:Example', new Set([...symbols, 'CustomSite:Website'])],
      [symbols[0], new Set<string>()],
    ]);
    const projection = buildExecutionProjection(
      graph,
      resolvePlatformReferences([...symbols, 'CustomSite:Website'], '67.0', now)
    );
    expect([...projection.graph.get('VisualforcePage:Example')!]).to.have.members([symbols[0], 'CustomSite:Website']);
  });
});
