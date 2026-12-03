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
    reference: 'force:highlightsPanel',
    resolver: 'salesforce-platform-contract',
    source: 'https://help.salesforce.com/s/articleView?id=000389818&type=1',
    reason:
      'Documented standard record-page component; target release, property and action compatibility remain separate checks.',
  },
];

const contractsByReference = new Map(contracts.map((contract) => [contract.reference, contract]));

export function getPlatformReferenceContract(reference: string): PlatformReferenceContract | undefined {
  return contractsByReference.get(reference);
}
