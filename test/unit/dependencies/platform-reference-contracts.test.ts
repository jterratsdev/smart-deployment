import { expect } from 'chai';
import { describe, it } from 'mocha';
import { buildExecutionProjection, resolvePlatformReferences } from '../../../src/dependencies/reference-resolution.js';
import type { DependencyGraph } from '../../../src/types/dependency.js';

const now = '2026-11-05T12:00:00.000Z';
const supported = [
  'lightningsnapin:prechatUI',
  'lightningsnapin:prechatAPI',
  'forceCommunity:base',
  'force:hasRecordId',
  'force:hasSObjectName',
  'force:appHostable',
  'flexipage:availableForAllPageTypes',
  'flexipage:availableForRecordHome',
  'ltng:require',
  'force:navigateToSObject',
  'ltng:selectSObject',
  'forceCommunity:availableForAllPageTypes',
  'force:lightningQuickAction',
  'lightning:actionOverride',
  'force:slds',
  'ltng:outApp',
  'forceCommunity:navigationMenuBase',
  'forceCommunity:themeLayout',
  'forceCommunity:seoAssistant',
  'flexipage:tab',
  'flexipage:tabset',
  'flexipage:richText',
  'force:detailPanel',
  'force:relatedListContainer',
  'force:highlightsPanel',
];

describe('Exact Aura platform contracts', () => {
  it('resolves documented intrinsic symbols while preserving resource and unknown prerequisites', () => {
    const unresolved = [
      'lightningsnapin:prechatUi',
      'lightningsnapin:prechatAPICustom',
      'lightningsnapin:unknownComponent',
      'vendor:prechatAPI',
      'AuraDefinitionBundle:prechatAPI',
      'forceCommunity:baseCustom',
      'vendor:base',
      'AuraDefinitionBundle:base',
      'force:unknownInterface',
      'flexipage:unknownInterface',
      'ltng:unknown',
      'forceCommunity:unknownInterface',
      'forceCommunity:themeHeroStarter',
      'force:unknownAction',
      'AuraDefinitionBundle:themeLayout',
      'AuraDefinitionBundle:selectSObject',
      'runtime_sales_activities:activityPanel',
      'lst:dynamicRelatedList',
      'forceChatter:publisher',
      'StaticResource:Library',
    ];
    const references = [...supported, ...unresolved];
    const graph: DependencyGraph = new Map([['AuraDefinitionBundle:Card', new Set(references)]]);
    const report = resolvePlatformReferences(references, '68.0', now);
    expect(report.observations.map((observation) => observation.reference)).to.deep.equal(supported);
    const projection = buildExecutionProjection(graph, report);
    expect([...projection.graph.get('AuraDefinitionBundle:Card')!]).to.deep.equal(unresolved);
    expect([...graph.get('AuraDefinitionBundle:Card')!]).to.deep.equal(references);
  });

  it('does not replace an included local definition with a platform observation', () => {
    const graph: DependencyGraph = new Map([
      ['AuraDefinitionBundle:Card', new Set(['ltng:require'])],
      ['ltng:require', new Set()],
    ]);
    const result = buildExecutionProjection(graph, resolvePlatformReferences(['ltng:require'], '68.0', now));
    expect(result.graph.get('AuraDefinitionBundle:Card')!.has('ltng:require')).to.equal(true);
  });

  it('keeps chat configuration and local bundle prerequisites when recognizing pre-chat platform symbols', () => {
    const symbols = ['lightningsnapin:prechatUI', 'lightningsnapin:prechatAPI'];
    const prerequisites = [
      'EmbeddedServiceConfig:Chat',
      'CustomField:Contact.Required__c',
      'AuraDefinitionBundle:CustomInput',
    ];
    const graph: DependencyGraph = new Map([['AuraDefinitionBundle:PreChat', new Set([...symbols, ...prerequisites])]]);
    const result = buildExecutionProjection(
      graph,
      resolvePlatformReferences([...symbols, ...prerequisites], '67.0', now)
    );
    expect([...result.graph.get('AuraDefinitionBundle:PreChat')!]).to.deep.equal(prerequisites);
    expect([...graph.get('AuraDefinitionBundle:PreChat')!]).to.deep.equal([...symbols, ...prerequisites]);
  });

  it('does not satisfy record-page field or action dependencies by recognizing a standard panel', () => {
    const panels = ['force:detailPanel', 'force:relatedListContainer', 'force:highlightsPanel'];
    const prerequisites = ['CustomField:Account.Required__c', 'QuickAction:Account.CustomAction'];
    const graph: DependencyGraph = new Map([['FlexiPage:Account_Record_Page', new Set([...panels, ...prerequisites])]]);
    const result = buildExecutionProjection(
      graph,
      resolvePlatformReferences([...panels, ...prerequisites], '68.0', now)
    );
    expect([...result.graph.get('FlexiPage:Account_Record_Page')!]).to.deep.equal(prerequisites);
  });

  for (const alteration of ['source', 'resolver', 'reference', 'apiVersion', 'completeness'] as const) {
    it(`rejects forged platform ${alteration}`, () => {
      const report = resolvePlatformReferences(['flexipage:availableForRecordHome'], '68.0', now);
      const observation = report.observations[0];
      if (alteration === 'source') observation.evidence!.source = 'https://untrusted.example/docs';
      if (alteration === 'resolver') observation.evidence!.resolver = 'unregistered';
      if (alteration === 'reference') observation.reference = 'flexipage:unknownInterface';
      if (alteration === 'apiVersion') observation.evidence!.apiVersion = '60.0';
      if (alteration === 'completeness') observation.evidence!.completeness = 'positive-only';
      const graph: DependencyGraph = new Map([['AuraDefinitionBundle:Card', new Set([observation.reference])]]);
      const result = buildExecutionProjection(graph, report);
      expect(result.graph.get('AuraDefinitionBundle:Card')!.size).to.equal(1);
      expect(result.resolutions.observations[0].status).to.equal('target-unknown');
    });
  }

  it('keeps exact names and the tested API coverage boundary', () => {
    expect(
      resolvePlatformReferences(
        ['force:hasrecordid', 'Force:hasRecordId', 'force:navigateToSobject', 'ltng:selectsObject'],
        '68.0',
        now
      ).observations
    ).to.be.empty;
    expect(resolvePlatformReferences(supported, '60.0', now).observations).to.be.empty;
    expect(resolvePlatformReferences(supported, '61.0', now).observations).to.have.length(supported.length);
  });
});
