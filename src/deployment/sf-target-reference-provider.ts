import { resolvePlatformReferences } from '../dependencies/reference-resolution.js';
import { throwIfApiRequestLimit } from '../errors/api-request-limit-error.js';
import type { NodeId } from '../types/dependency.js';
import type {
  ReferenceEvidence,
  ReferenceResolution,
  ReferenceResolutionProvider,
  ReferenceResolutionReport,
  ReferenceTargetContext,
} from '../types/reference-resolution.js';
import {
  createTargetPermissionFieldObserver,
  type TargetPermissionFieldLookup,
} from './target-permission-field-observer.js';
import { createTargetLayoutColumnObserver, type TargetLayoutDescribe } from './target-layout-column-observer.js';
import { connectTargetReferences } from './target-reference-connection.js';
import { createTargetQuickActionParentObserver } from './target-quick-action-parent-observer.js';
import { createTargetListViewColumnObserver } from './target-list-view-column-observer.js';
import type { TargetListViewLookup } from './target-list-view-lookup.js';
import type { TargetListViewSnapshotLookup } from './target-list-view-snapshot.js';
import { createActivityFilterObserver, type ListViewMetadataReader } from './target-activity-list-view.js';
import { createTargetListViewFilterObserver } from './target-list-view-filter-observer.js';
import {
  createTargetExternalServiceActionObserver,
  type TargetExternalServiceActionLookup,
} from './target-external-service-action-observer.js';
import { createTargetAssetLibraryObserver, type TargetAssetLibraryLookup } from './target-asset-library-observer.js';
import { createTargetQuickActionObserver, type TargetQuickActionLister } from './target-quick-action-inventory.js';
import { createTargetReportColumnObserver } from './target-report-column-observer.js';
import {
  createTargetStandardPermissionSetObserver,
  type TargetStandardPermissionSetLookup,
} from './target-standard-permission-set-observer.js';
import { observeDashboardNavigation, type DashboardLookup } from './target-dashboard-navigation.js';
import {
  createTargetDashboardColumnObserver,
  type TargetSavedReportLookup,
} from './target-dashboard-column-observer.js';
import type { TargetReportDescribe } from './target-report-projection.js';
import { createTargetReportSchemaObserver, type TargetReportSchemaDescribe } from './target-report-schema-observer.js';
import { observeTranslationField } from './target-translation-field-observer.js';
import { createTargetDescribeCache, type TargetObjectDescription } from './target-object-schema.js';
import {
  createTargetReportFolderShareObserver,
  type TargetFolderUserLookup,
} from './target-report-folder-share-observer.js';

import {
  createTargetMetadataObserver,
  isTargetMetadataType,
  type TargetMetadataLister,
} from './target-metadata-inventory.js';

type ObjectDescription = TargetObjectDescription;
type MatchingRuleRecord = { DeveloperName: string; SobjectType: string; RuleStatus: string };
type TabDefinitionResult = { records: Array<{ Name: string }>; done: boolean };
export type TargetReferenceConnection = {
  permissionField?: TargetPermissionFieldLookup;
  externalServiceAction?: TargetExternalServiceActionLookup;
  listView?: TargetListViewLookup;
  listViewMetadata?: ListViewMetadataReader;
  listViewSnapshot?: TargetListViewSnapshotLookup;
  layouts?: TargetLayoutDescribe;
  identity(): Promise<{ orgId: string; principal: string }>;
  listMetadata?: TargetMetadataLister;
  describe(objectName: string): Promise<ObjectDescription>;
  describeTooling?: (objectName: string) => Promise<ObjectDescription>;
  reportDescribe?: TargetReportDescribe;
  reportSchema?: TargetReportSchemaDescribe;
  folderUser?: TargetFolderUserLookup;
  savedReport?: TargetSavedReportLookup;
  dashboardById?: DashboardLookup;
  standardPermissionSet?: TargetStandardPermissionSetLookup;
  assetLibrary?: TargetAssetLibraryLookup;
  tabs(): Promise<Array<{ name: string }>>;
  tabDefinitions?(): Promise<TabDefinitionResult>;
  quickActions?: TargetQuickActionLister;
  matchingRules(): Promise<{ records: MatchingRuleRecord[]; done: boolean }>;
};
type ProviderOptions = {
  connect?: (targetOrg: string, apiVersion: string) => Promise<TargetReferenceConnection>;
  now?: () => string;
};
type ReferenceQuery = { reference: NodeId; kind: string; name: string; owner?: string; field?: string };

function queryFor(reference: NodeId): ReferenceQuery {
  const separator = reference.indexOf(':');
  const kind = reference.slice(0, separator);
  const name = reference.slice(separator + 1);
  const [owner, field, extra] = name.split('.');
  if (
    ['CustomField', 'ToolingField'].includes(kind) &&
    !extra &&
    owner &&
    field &&
    /^[A-Za-z][\w]*$/.test(owner) &&
    /^[A-Za-z][\w]*$/.test(field)
  )
    return { reference, kind, name, owner, field };
  if (kind === 'CustomObject' && /^[A-Za-z][\w]*$/.test(name)) return { reference, kind, name, owner: name };
  return { reference, kind, name };
}

function unknown(reference: NodeId, reason: string, evidence?: ReferenceEvidence): ReferenceResolution {
  return { reference, status: 'target-unknown', reason, evidence };
}

async function observeBatches(
  queries: readonly ReferenceQuery[],
  observe: (query: ReferenceQuery) => Promise<ReferenceResolution>
): Promise<ReferenceResolution[]> {
  const observations = await Promise.all(
    queries
      .slice(0, 8)
      .map(async (query) =>
        observe(query).catch(() => unknown(query.reference, 'Target response could not be interpreted safely.'))
      )
  );
  return queries.length > 8 ? observations.concat(await observeBatches(queries.slice(8), observe)) : observations;
}

/** Per-call observations only: no cross-org or persistent readiness cache. */
export class SfTargetReferenceProvider implements ReferenceResolutionProvider {
  private readonly connect: NonNullable<ProviderOptions['connect']>;
  private readonly now: NonNullable<ProviderOptions['now']>;

  public constructor(options: ProviderOptions = {}) {
    this.connect = options.connect ?? connectTargetReferences;
    this.now = options.now ?? ((): string => new Date().toISOString());
  }

  public async resolve(
    references: readonly NodeId[],
    targetOrg: string,
    apiVersion: string
  ): Promise<ReferenceResolutionReport> {
    const queries = [...new Set(references)].sort().map(queryFor);
    if (!targetOrg.trim())
      return {
        observations: queries.map((query) =>
          unknown(query.reference, 'An explicit target org is required for reference verification.')
        ),
      };
    if (!/^\d+\.0$/.test(apiVersion) || Number(apiVersion) < 61)
      return {
        observations: queries.map((query) =>
          unknown(query.reference, 'Unsupported API version for reference verification.')
        ),
      };
    let connection: TargetReferenceConnection;
    let target: ReferenceTargetContext;
    try {
      connection = await this.connect(targetOrg, apiVersion);
      const identity = await connection.identity();
      if (!identity.orgId || !identity.principal) throw new Error('Incomplete identity');
      target = { ...identity, apiVersion };
    } catch (error) {
      throwIfApiRequestLimit(error);
      return {
        observations: queries.map(
          (query) =>
            this.platformObservation(query.reference, apiVersion) ??
            unknown(query.reference, 'Target identity could not be verified.')
        ),
      };
    }
    return { target, observations: await this.observeReferences(connection, queries, target) };
  }

  private async observeReferences(
    connection: TargetReferenceConnection,
    queries: readonly ReferenceQuery[],
    target: ReferenceTargetContext
  ): Promise<ReferenceResolution[]> {
    const observeMetadata = createTargetMetadataObserver(connection.listMetadata?.bind(connection));
    const observeExternalAction = createTargetExternalServiceActionObserver(
      connection.externalServiceAction?.bind(connection)
    );
    const observeAssetLibrary = createTargetAssetLibraryObserver(connection.assetLibrary?.bind(connection));
    const observeStandardPermissionSet = createTargetStandardPermissionSetObserver(
      connection.standardPermissionSet?.bind(connection)
    );
    const observeQuickAction = createTargetQuickActionObserver(connection.quickActions?.bind(connection));
    const describe = createTargetDescribeCache(connection.describe.bind(connection));
    const describeTooling = createTargetDescribeCache(async (owner) => connection.describeTooling?.(owner));
    const schemaResolvers = new Map([
      ['ToolingField', describeTooling],
      ['CustomField', describe],
      ['CustomObject', describe],
    ]);
    const observeQuickActionParent = createTargetQuickActionParentObserver(describe);
    const observeListViewColumn = createTargetListViewColumnObserver(describe, connection.listView?.bind(connection));
    const activity = createActivityFilterObserver(
      describe,
      connection.listViewMetadata?.bind(connection),
      connection.reportSchema?.bind(connection)
    );
    const observeListViewFilter = createTargetListViewFilterObserver(
      describe,
      connection.listViewSnapshot?.bind(connection)
    );
    const referenceObservers = new Map([
      [
        'TranslationField',
        {
          observe: (ref: string, evidence: ReferenceEvidence) => observeTranslationField(ref, describe, evidence),
          source: () => 'REST:object describe',
        },
      ],
      [
        'PermissionField',
        {
          observe: createTargetPermissionFieldObserver(connection.permissionField?.bind(connection)),
          source: () => 'ToolingAPI:FieldDefinition and DataAPI:FieldPermissions',
        },
      ],
      [
        'ExternalServiceAction',
        {
          observe: observeExternalAction,
          source: (name: string) =>
            `/services/data/v${target.apiVersion}/actions/custom/externalService/${encodeURIComponent(name)}`,
        },
      ],
      [
        'DashboardNavigation',
        {
          observe: (ref: string, evidence: ReferenceEvidence) =>
            observeDashboardNavigation(ref, connection.dashboardById?.bind(connection), evidence),
          source: () => 'SOQL:Dashboard and Folder by ID',
        },
      ],
      [
        'ListViewColumn',
        { observe: observeListViewColumn, source: () => 'MetadataAPI:ListView and REST:ListView/object describe' },
      ],
      [
        'ListViewFilter',
        {
          observe: (ref: string, evidence: ReferenceEvidence) =>
            ref.startsWith('ListViewFilter:Activity.') ? activity(ref, evidence) : observeListViewFilter(ref, evidence),
          source: () => 'MetadataAPI:ListView and REST:ListView predicate/object describe',
        },
      ],
    ]);
    const observeLayoutColumn = createTargetLayoutColumnObserver(describe, connection.layouts?.bind(connection));
    const observeReportColumn = createTargetReportColumnObserver(describe, connection.reportDescribe?.bind(connection));
    const observeReportSchema = createTargetReportSchemaObserver(connection.reportSchema?.bind(connection), describe);
    const observeDashboardColumn = createTargetDashboardColumnObserver(
      connection.savedReport?.bind(connection),
      observeReportSchema
    );
    const observeFolderShare = createTargetReportFolderShareObserver(connection.folderUser?.bind(connection));
    const tabs = queries.some((query) => query.kind === 'CustomTab')
      ? connection.tabs().catch(() => undefined)
      : Promise.resolve(undefined);
    const tabDefinitions = queries.some((query) => query.kind === 'CustomTab')
      ? connection.tabDefinitions?.().catch(() => undefined)
      : undefined;
    const rules = queries.some((query) => query.kind === 'MatchingRule')
      ? connection.matchingRules().catch(() => undefined)
      : Promise.resolve(undefined);
    // Bound concurrency; each owner describe is shared within this resolve call.
    return observeBatches(queries, async (query) => {
      const platform = this.platformObservation(query.reference, target.apiVersion);
      if (platform) return platform;
      if (query.owner) {
        const describeSchema = schemaResolvers.get(query.kind)!;
        return this.schemaObservation(query, await describeSchema(query.owner), target);
      }
      if (query.kind === 'LayoutRelatedListColumn')
        return observeLayoutColumn(
          query.reference,
          this.evidence(target, 'REST:Layout and object schema descriptions')
        );
      if (query.kind === 'QuickActionParentField')
        return observeQuickActionParent(
          query.reference,
          this.evidence(target, 'REST:QuickAction parent object schema')
        );
      const referenceObserver = referenceObservers.get(query.kind);
      if (referenceObserver)
        return referenceObserver.observe(query.reference, this.evidence(target, referenceObserver.source(query.name)));
      if (query.kind === 'ReportTypeColumn' || query.kind === 'ReportTypeRelationship')
        return observeReportColumn(query.reference, this.evidence(target, 'REST:ReportTypeColumn'));
      if (query.kind === 'ReportSchema' || query.kind === 'ReportColumn')
        return observeReportSchema(query.reference, this.evidence(target, 'REST:ReportSchema'));
      if (query.kind === 'DashboardReportColumn')
        return observeDashboardColumn(
          query.reference,
          this.evidence(target, 'MetadataAPI:Report identity and REST:Report describe/schema')
        );
      if (query.kind === 'ReportFolderShare' || query.kind === 'DashboardFolderShare' || query.kind === 'DashboardUser')
        return observeFolderShare(query.reference, this.evidence(target, 'SOQL:User by exact Username'));
      if (isTargetMetadataType(query.kind))
        return observeMetadata(
          query.reference,
          query.kind,
          query.name,
          this.evidence(target, `MetadataAPI:listMetadata:${query.kind}`)
        );
      if (query.kind === 'PermissionSet')
        return observeStandardPermissionSet(
          query.reference,
          this.evidence(target, 'SOQL:PermissionSet by exact Name and NamespacePrefix')
        );
      if (query.kind === 'ContentAssetLink')
        return observeAssetLibrary(
          query.reference,
          this.evidence(target, 'SOQL:ContentWorkspace by exact DeveloperName')
        );
      if (query.kind === 'CustomTab') return this.tabObservation(query, await tabs, target, await tabDefinitions);
      if (query.kind === 'QuickAction')
        return observeQuickAction(query.reference, query.name, this.evidence(target, 'REST:QuickAction'));
      if (query.kind === 'MatchingRule') return this.ruleObservation(query, await rules, target);
      return unknown(query.reference, 'No target resolver is registered for this reference kind.');
    });
  }

  private evidence(target: ReferenceTargetContext, source: string): ReferenceEvidence {
    return {
      ...target,
      resolver: 'salesforce-target-api',
      source,
      observedAt: this.now(),
      completeness: 'positive-only',
    };
  }

  private platformObservation(reference: string, apiVersion: string): ReferenceResolution | undefined {
    return resolvePlatformReferences([reference], apiVersion, this.now()).observations[0];
  }

  private schemaObservation(
    query: ReferenceQuery,
    description: ObjectDescription | undefined,
    target: ReferenceTargetContext
  ): ReferenceResolution {
    const evidence = this.evidence(
      target,
      `/services/data/v${target.apiVersion}/${query.kind === 'ToolingField' ? 'tooling/' : ''}sobjects/${
        query.owner ?? ''
      }/describe`
    );
    if (!description || description.name !== query.owner || !Array.isArray(description.fields))
      return unknown(query.reference, 'Object schema was not available to the authenticated principal.', evidence);
    if (query.kind === 'CustomObject' || description.fields.some((field) => field.name === query.field))
      return {
        reference: query.reference,
        status: 'target-present',
        reason: 'Exact identity observed in the target object schema.',
        evidence,
      };
    return unknown(query.reference, 'Field was not observed; schema visibility does not prove absence.', evidence);
  }

  private tabObservation(
    query: ReferenceQuery,
    tabs: Array<{ name: string }> | undefined,
    target: ReferenceTargetContext,
    definitions?: TabDefinitionResult
  ): ReferenceResolution {
    const evidence = this.evidence(target, `/services/data/v${target.apiVersion}/tabs`);
    if (Array.isArray(tabs) && tabs.some((tab) => tab.name === query.name))
      return {
        reference: query.reference,
        status: 'target-present',
        reason: 'Exact tab identity is available to the authenticated principal.',
        evidence,
      };
    const matches = definitions?.records.filter((tab) => tab.Name === query.name) ?? [];
    const definitionEvidence = this.evidence(target, 'ToolingAPI:TabDefinition');
    if (matches.length === 1)
      return {
        reference: query.reference,
        status: 'target-present',
        reason: 'Exact tab definition observed in the target inventory; display availability is a separate check.',
        evidence: definitionEvidence,
      };
    if (matches.length > 1)
      return {
        reference: query.reference,
        status: 'ambiguous',
        reason: 'Multiple tab definitions returned for the same identity.',
        evidence: definitionEvidence,
      };
    return unknown(
      query.reference,
      'Tab was not observed; visibility and partial inventories do not prove absence.',
      definitions ? definitionEvidence : evidence
    );
  }

  private ruleObservation(
    query: ReferenceQuery,
    result: { records: MatchingRuleRecord[]; done: boolean } | undefined,
    target: ReferenceTargetContext
  ): ReferenceResolution {
    const evidence = this.evidence(target, 'SOQL:SELECT DeveloperName, SobjectType, RuleStatus FROM MatchingRule');
    const matches = Array.isArray(result?.records)
      ? result.records.filter((rule) => `${rule.SobjectType}.${rule.DeveloperName}` === query.name)
      : [];
    if (matches.length > 1)
      return {
        reference: query.reference,
        status: 'ambiguous',
        reason: 'Multiple matching rules returned for the same identity.',
        evidence,
      };
    if (matches.length === 1)
      return {
        reference: query.reference,
        status: 'target-present',
        reason: 'Exact matching rule identity observed; activation is recorded separately.',
        readiness:
          matches[0].RuleStatus === 'Active' ? 'active' : matches[0].RuleStatus === 'Inactive' ? 'inactive' : 'unknown',
        evidence,
      };
    return unknown(
      query.reference,
      result?.done
        ? 'Matching rule was not observed; query visibility does not prove absence.'
        : 'Matching rule lookup was unavailable or incomplete.',
      evidence
    );
  }
}
