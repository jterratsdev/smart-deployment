import { Org } from '@salesforce/core';
import { createTargetPermissionFieldLookup } from './target-permission-field-lookup.js';
import { createTargetListViewColumnLookup } from './target-list-view-lookup.js';
import { createTargetListViewSnapshotLookup, type ListViewMetadata } from './target-list-view-snapshot.js';
import { readTargetListViewInventory } from './target-list-view-inventory.js';
import type { TargetLayoutDescription } from './target-layout-column-observer.js';
import type { TargetReferenceConnection } from './sf-target-reference-provider.js';
import type { TargetAssetLibrary } from './target-asset-library-observer.js';
import type { TargetStandardPermissionSet } from './target-standard-permission-set-observer.js';
import type { TargetReportDescription } from './target-report-projection.js';
import type { TargetReportSchemaDescription } from './target-report-schema-observer.js';
import type { TargetFolderUser } from './target-report-folder-share-observer.js';
import type { TargetSavedReport } from './target-dashboard-column-observer.js';
import type { DashboardDestination } from './target-dashboard-navigation.js';
import type { TargetExternalServiceAction } from './target-external-service-action-observer.js';
type MatchingRuleRecord = { DeveloperName: string; SobjectType: string; RuleStatus: string };
type TabDefinitionResult = { records: Array<{ Name: string }>; done: boolean };

export async function connectTargetReferences(
  targetOrg: string,
  apiVersion: string
): Promise<TargetReferenceConnection> {
  const connection = (await Org.create({ aliasOrUsername: targetOrg })).getConnection(apiVersion);
  const listViewMetadata = async (fullName: string): Promise<ListViewMetadata> => {
    const definition = await connection.metadata.read('ListView', fullName);
    return {
      fullName: definition.fullName ?? undefined,
      columns: definition.columns,
      filterScope: definition.filterScope,
      booleanFilter: definition.booleanFilter ?? undefined,
      filters: definition.filters.map((filter) => ({
        field: filter.field,
        operation: filter.operation,
        ...(filter.value == null ? {} : { value: filter.value }),
      })),
    };
  };
  const listViewSnapshot = createTargetListViewSnapshotLookup({
    list: async (owner) =>
      readTargetListViewInventory(
        owner,
        async (name) =>
          connection.request(`/services/data/v${apiVersion}/sobjects/${encodeURIComponent(name)}/listviews`),
        async (soql) => connection.query(soql)
      ),
    metadata: listViewMetadata,
    describe: async (owner, id) =>
      connection.request(
        `/services/data/v${apiVersion}/sobjects/${encodeURIComponent(owner)}/listviews/${encodeURIComponent(
          id
        )}/describe`
      ),
  });
  return {
    permissionField: createTargetPermissionFieldLookup(connection),
    externalServiceAction: async (name) =>
      connection.request<TargetExternalServiceAction>(
        `/services/data/v${apiVersion}/actions/custom/externalService/${encodeURIComponent(name)}`
      ),
    listViewSnapshot,
    listViewMetadata,
    listView: createTargetListViewColumnLookup(listViewSnapshot),
    layouts: async (owner) =>
      connection.request<TargetLayoutDescription>(
        `/services/data/v${apiVersion}/sobjects/${encodeURIComponent(owner)}/describe/layouts`
      ),
    identity: async (): Promise<{ orgId: string; principal: string }> => {
      const identity = await connection.identity();
      return { orgId: identity.organization_id, principal: identity.user_id };
    },
    listMetadata: async (type) => connection.metadata.list([{ type }], apiVersion),
    assetLibrary: async () =>
      connection
        .sobject('ContentWorkspace')
        .find<TargetAssetLibrary>({ DeveloperName: 'sfdc_asset_company_assets' }, ['Id', 'DeveloperName'])
        .limit(2),
    standardPermissionSet: async (name, namespace) =>
      connection
        .sobject('PermissionSet')
        .find<TargetStandardPermissionSet>({ Name: name, NamespacePrefix: namespace, IsOwnedByProfile: false }, [
          'Name',
          'NamespacePrefix',
          'IsOwnedByProfile',
          'Type',
        ])
        .limit(2),
    describe: async (objectName) => connection.describe(objectName),
    describeTooling: async (objectName) =>
      connection.request(`/services/data/v${apiVersion}/tooling/sobjects/${encodeURIComponent(objectName)}/describe`),
    dashboardById: async (id): Promise<{ records: DashboardDestination[]; done: boolean }> => {
      if (!/^01Z[A-Za-z0-9]{12}(?:[A-Za-z0-9]{3})?$/.test(id)) throw new Error('Invalid dashboard ID');
      return connection.query<DashboardDestination>(
        `SELECT Id,DeveloperName,Folder.DeveloperName,Folder.ParentId FROM Dashboard WHERE Id='${id}'`
      );
    },
    reportDescribe: async (name) =>
      connection.request<TargetReportDescription>(`/services/data/v${apiVersion}/analytics/reportTypes/${name}__c`),
    reportSchema: async (name) =>
      connection.request<TargetReportSchemaDescription>(
        `/services/data/v${apiVersion}/analytics/reportTypes/${encodeURIComponent(name)}`
      ),
    folderUser: async (username) =>
      connection
        .sobject('User')
        .find<TargetFolderUser>({ Username: username }, ['Id', 'Username', 'IsActive'])
        .limit(2),
    savedReport: async (fullName): Promise<TargetSavedReport | undefined> => {
      const folder = fullName.slice(0, fullName.lastIndexOf('/'));
      const records = await connection.metadata.list([{ type: 'Report', folder }], apiVersion);
      const matches = records.filter((record) => record.type === 'Report' && record.fullName === fullName);
      if (matches.length !== 1 || !/^00O[A-Za-z0-9]{12}(?:[A-Za-z0-9]{3})?$/.test(matches[0].id)) return undefined;
      const description = await connection.request<Pick<TargetSavedReport, 'reportMetadata'>>(
        `/services/data/v${apiVersion}/analytics/reports/${matches[0].id}/describe`
      );
      return { fullName, id: matches[0].id, reportMetadata: description.reportMetadata };
    },
    tabs: async () => connection.request<Array<{ name: string }>>(`/services/data/v${apiVersion}/tabs`),
    quickActions: async (owner) =>
      connection.request<Array<{ name: string }>>(
        `/services/data/v${apiVersion}/${owner ? `sobjects/${owner}/` : ''}quickActions`
      ),
    tabDefinitions: async (): Promise<TabDefinitionResult> => {
      const result = await connection.tooling.query<{ Name: string }>('SELECT Name FROM TabDefinition');
      return { records: result.records, done: result.done };
    },
    matchingRules: async (): Promise<{ records: MatchingRuleRecord[]; done: boolean }> => {
      const result = await connection.query<MatchingRuleRecord>(
        'SELECT DeveloperName, SobjectType, RuleStatus FROM MatchingRule'
      );
      return { records: result.records, done: result.done };
    },
  };
}
