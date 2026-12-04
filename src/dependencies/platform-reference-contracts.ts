export type PlatformReferenceContract = {
  readonly reference: string;
  readonly resolver: 'salesforce-platform-contract';
  readonly source: string;
  readonly reason: string;
};

const documentationRoot = 'https://developer.salesforce.com/docs/platform/lightning-component-reference/guide/';

export const RECORD_ID_PLATFORM_CONTRACT: PlatformReferenceContract = {
  reference: 'force:hasRecordId',
  resolver: 'salesforce-platform-contract',
  source: `${documentationRoot}force-has-record-id.html`,
  reason: 'Documented Aura marker interface; not a deployable bundle.',
};

/** Exact framework symbols only. Feature-specific namespaces require separate evidence. */
const contracts: readonly PlatformReferenceContract[] = [
  RECORD_ID_PLATFORM_CONTRACT,
  ...['site:previewAsAdmin', 'site:googleAnalyticsTracking'].map(
    (symbol): PlatformReferenceContract => ({
      reference: `VisualforceComponent:${symbol}`,
      resolver: 'salesforce-platform-contract',
      source:
        'https://developer.salesforce.com/docs/platform/salesforce-pages-developers-guide/guide/pages-compref.html',
      reason:
        'Documented standard Visualforce Sites component; site enablement, analytics configuration and runtime behavior remain separate checks.',
    })
  ),
  ...['lightningsnapin:prechatUI', 'lightningsnapin:prechatAPI'].map(
    (reference): PlatformReferenceContract => ({
      reference,
      resolver: 'salesforce-platform-contract',
      source:
        'https://developer.salesforce.com/docs/service/embedded-services-web-dev-guide/guide/snapins-web-lightning-components-prechat.html',
      reason:
        'Documented Embedded Service pre-chat interface or API component; chat setup, field configuration and runtime availability remain separate prerequisites.',
    })
  ),
  {
    reference: 'forceCommunity:base',
    resolver: 'salesforce-platform-contract',
    source: 'https://developer.salesforce.com/docs/platform/aura-platform/guide/tokens-standard-communities.html',
    reason: 'Documented Experience Builder token base; token values and site compatibility remain separate checks.',
  },
  {
    reference: 'force:hasSObjectName',
    resolver: 'salesforce-platform-contract',
    source: `${documentationRoot}force-has-sobject-name.html`,
    reason: 'Documented Aura record-context marker interface; not a deployable bundle.',
  },
  {
    reference: 'force:appHostable',
    resolver: 'salesforce-platform-contract',
    source: `${documentationRoot}force-app-hostable.html`,
    reason: 'Documented Aura custom-tab marker interface; not a deployable bundle.',
  },
  {
    reference: 'flexipage:availableForAllPageTypes',
    resolver: 'salesforce-platform-contract',
    source: `${documentationRoot}flexipage-available-for-all-page-types.html`,
    reason: 'Documented Aura Lightning App Builder interface; not a deployable bundle.',
  },
  {
    reference: 'flexipage:availableForRecordHome',
    resolver: 'salesforce-platform-contract',
    source: `${documentationRoot}flexipage-available-for-record-home.html`,
    reason: 'Documented Aura record-page interface; not a deployable bundle.',
  },
  {
    reference: 'ltng:require',
    resolver: 'salesforce-platform-contract',
    source: `${documentationRoot}ltng-require.html`,
    reason: 'Documented Aura resource-loader component; referenced static resources remain separate prerequisites.',
  },
  {
    reference: 'force:navigateToSObject',
    resolver: 'salesforce-platform-contract',
    source: `${documentationRoot}force-navigate-to-sobject.html`,
    reason: 'Documented platform navigation event; runtime container and record compatibility remain separate checks.',
  },
  {
    reference: 'ltng:selectSObject',
    resolver: 'salesforce-platform-contract',
    source: `${documentationRoot}ltng-select-sobject.html`,
    reason: 'Documented platform record-selection event; not a deployable event bundle.',
  },
  {
    reference: 'forceCommunity:availableForAllPageTypes',
    resolver: 'salesforce-platform-contract',
    source: 'https://developer.salesforce.com/docs/platform/communities-dev/guide/components-config-for-builder.html',
    reason:
      'Documented Experience Builder marker interface; site features and component compatibility remain separate checks.',
  },
  ...['force:lightningQuickAction', 'lightning:actionOverride'].map(
    (reference): PlatformReferenceContract => ({
      reference,
      resolver: 'salesforce-platform-contract',
      source: 'https://developer.salesforce.com/docs/platform/aura-platform/guide/components-using-lex-s1.html',
      reason:
        'Documented action marker interface; action configuration and runtime compatibility remain separate checks.',
    })
  ),
  {
    reference: 'force:slds',
    resolver: 'salesforce-platform-contract',
    source: 'https://developer.salesforce.com/docs/platform/aura-platform/guide/apps-slds.html',
    reason: 'Documented platform application base providing SLDS resources; not a local application bundle.',
  },
  {
    reference: 'ltng:outApp',
    resolver: 'salesforce-platform-contract',
    source: 'https://developer.salesforce.com/docs/platform/lwc/guide/lightning-out-dependencies',
    reason: 'Documented Lightning Out application base; declared custom dependencies remain prerequisites.',
  },
  {
    reference: 'forceCommunity:navigationMenuBase',
    resolver: 'salesforce-platform-contract',
    source: `${documentationRoot}forceCommunity-navigation-menu-base.html`,
    reason: 'Documented platform navigation base component; menu data and site compatibility remain separate checks.',
  },
  {
    reference: 'forceCommunity:themeLayout',
    resolver: 'salesforce-platform-contract',
    source:
      'https://developer.salesforce.com/docs/platform/communities-dev/guide/communities-dev-customize-theme-configure.html',
    reason: 'Documented theme layout marker interface; custom theme components remain separate prerequisites.',
  },
  {
    reference: 'forceCommunity:seoAssistant',
    resolver: 'salesforce-platform-contract',
    source:
      'https://developer.salesforce.com/docs/platform/api-metadata/references/meta-types/metadata-experiencebundle.html',
    reason: 'Documented built-in Aura site SEO component; SEO properties remain subject to native validation.',
  },
  ...['flexipage:tab', 'flexipage:tabset', 'flexipage:richText', 'force:detailPanel', 'force:relatedListContainer'].map(
    (reference): PlatformReferenceContract => ({
      reference,
      resolver: 'salesforce-platform-contract',
      source: 'https://resources.docs.salesforce.com/latest/latest/en-us/sfdc/pdf/api_meta.pdf',
      reason:
        'Intrinsic page composition component in the documented FlexiPage example; property and field compatibility are separate checks.',
    })
  ),
  {
    reference: 'flexipage:recentItems',
    resolver: 'salesforce-platform-contract',
    source: 'https://resources.docs.salesforce.com/latest/latest/en-us/sfdc/pdf/api_meta.pdf',
    reason:
      'Standard component in the documented FlexiPage example; configured entityNames remain object prerequisites and properties require native validation.',
  },
  {
    reference: 'force:highlightsPanel',
    resolver: 'salesforce-platform-contract',
    source: 'https://help.salesforce.com/s/articleView?id=000389818&type=1',
    reason:
      'Documented standard record-page component; target release, property and action compatibility remain separate checks.',
  },
  {
    reference: 'flexipage:filterListCard',
    resolver: 'salesforce-platform-contract',
    source: 'https://help.salesforce.com/s/issue?id=a028c00000gAypiAAC&language=en_US',
    reason:
      'Standard list-view component documented by Salesforce; the configured object and list view remain prerequisites and compatibility requires native validation.',
  },
];

const contractsByReference = new Map(contracts.map((contract) => [contract.reference, contract]));

export function getPlatformReferenceContract(reference: string): PlatformReferenceContract | undefined {
  return contractsByReference.get(reference);
}
