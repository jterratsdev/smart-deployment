import { readFile } from 'node:fs/promises';
import { parseDashboard } from '../../parsers/dashboard-parser.js';
import { parseMetadataFolderShares } from '../../parsers/report-folder-parser.js';
import type { MetadataComponent } from '../../types/metadata.js';
import { scanMetadataFiles } from './scanner-runtime.js';
import { folderMetadataName } from './folder-metadata-name.js';

export async function scanDashboards(
  packagePath: string,
  errors: string[],
  shouldIgnore: (filePath: string) => boolean
): Promise<MetadataComponent[]> {
  const results = await Promise.all([
    scanMetadataFiles(
      packagePath,
      '**/dashboards/**/*.dashboard-meta.xml',
      errors,
      'Dashboard',
      shouldIgnore,
      (filePath) => parseComponent(packagePath, filePath, 'Dashboard')
    ),
    scanMetadataFiles(
      packagePath,
      '**/dashboards/**/*.dashboardFolder-meta.xml',
      errors,
      'DashboardFolder',
      shouldIgnore,
      (filePath) => parseComponent(packagePath, filePath, 'DashboardFolder')
    ),
  ]);
  return results.flat();
}

async function parseComponent(
  packagePath: string,
  filePath: string,
  type: 'Dashboard' | 'DashboardFolder'
): Promise<MetadataComponent> {
  const suffix = type === 'Dashboard' ? '.dashboard-meta.xml' : '.dashboardFolder-meta.xml';
  const name = folderMetadataName(packagePath, filePath, 'dashboards', suffix);
  if (type === 'Dashboard' && !name.includes('/')) throw new Error('Dashboard requires a folder-qualified source name');
  const xml = await readFile(filePath, 'utf8');
  const dependencies =
    type === 'Dashboard'
      ? dashboardDependencies(xml)
      : new Set(
          parseMetadataFolderShares(xml, 'DashboardFolder').map(
            (share) => `DashboardFolderShare:${encodeURIComponent(share.type)}:${encodeURIComponent(share.principal)}`
          )
        );
  if (name.includes('/')) dependencies.add(`DashboardFolder:${name.slice(0, name.lastIndexOf('/'))}`);
  return { name, type, filePath, dependencies, dependents: new Set(), priorityBoost: 0 };
}

function dashboardDependencies(xml: string): Set<string> {
  const facts = parseDashboard(xml);
  const dependencies = new Set<string>();
  for (const user of [facts.owner, facts.runningUser]) {
    if (user) dependencies.add(`DashboardUser:${encodeURIComponent(user)}`);
  }
  for (const component of facts.components) {
    dependencies.add(`Report:${component.report}`);
    for (const column of component.columns)
      dependencies.add(`DashboardReportColumn:${encodeURIComponent(component.report)}:${encodeURIComponent(column)}`);
    if (component.drillDownUrl) dependencies.add(`DashboardNavigation:${encodeURIComponent(component.drillDownUrl)}`);
  }
  return dependencies;
}
