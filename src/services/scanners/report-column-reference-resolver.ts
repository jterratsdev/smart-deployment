import type { MetadataComponent } from '../../types/metadata.js';

/** Local source definitions retain ordering even when the same field already exists in the target. */
export function resolveLocalReportColumns(components: readonly MetadataComponent[]): MetadataComponent[] {
  const dashboardColumns = localDashboardColumns(components);
  const fields = new Set(
    components
      .filter((component) => component.type === 'CustomField')
      .map((component) => `CustomField:${component.name}`)
  );
  const resolveField = (reference: string): string => {
    const match = /^ReportTypeColumn:[A-Za-z][\w]*:([A-Za-z][\w]*):([A-Za-z][\w]*)$/.exec(reference);
    const field = match ? `CustomField:${match[1]}.${match[2]}` : undefined;
    return field && fields.has(field) ? field : reference;
  };
  const resolveDashboard = (reference: string): string => dashboardColumns.get(reference) ?? reference;
  return components.map((component) => {
    if (component.type !== 'ReportType' && component.type !== 'Dashboard') return component;
    const resolve = component.type === 'Dashboard' ? resolveDashboard : resolveField;
    return {
      ...component,
      dependencies: new Set([...component.dependencies].map(resolve)),
      ...(component.dependencyDetails
        ? {
            dependencyDetails: component.dependencyDetails.map((detail) => ({
              ...detail,
              nodeId: resolve(detail.nodeId),
            })),
          }
        : {}),
    };
  });
}

function localDashboardColumns(components: readonly MetadataComponent[]): Map<string, string> {
  const reports = new Map<string, MetadataComponent | undefined>();
  for (const component of components) {
    if (component.type === 'Report') reports.set(component.name, reports.has(component.name) ? undefined : component);
  }
  const columns = new Map<string, string>();
  for (const [name, report] of reports) {
    if (report?.facts?.kind !== 'report') continue;
    for (const column of report.facts.dashboardColumns)
      columns.set(
        'DashboardReportColumn:' + encodeURIComponent(name) + ':' + encodeURIComponent(column),
        'Report:' + name
      );
  }
  return columns;
}
