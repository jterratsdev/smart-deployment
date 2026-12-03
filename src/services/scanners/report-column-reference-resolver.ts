import type { MetadataComponent } from '../../types/metadata.js';

/** Local source definitions retain ordering even when the same field already exists in the target. */
export function resolveLocalReportColumns(components: readonly MetadataComponent[]): MetadataComponent[] {
  const fields = new Set(
    components
      .filter((component) => component.type === 'CustomField')
      .map((component) => `CustomField:${component.name}`)
  );
  const resolve = (reference: string): string => {
    const match = /^ReportTypeColumn:[A-Za-z][\w]*:([A-Za-z][\w]*):([A-Za-z][\w]*)$/.exec(reference);
    const field = match ? `CustomField:${match[1]}.${match[2]}` : undefined;
    return field && fields.has(field) ? field : reference;
  };
  return components.map((component) =>
    component.type !== 'ReportType'
      ? component
      : {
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
        }
  );
}
