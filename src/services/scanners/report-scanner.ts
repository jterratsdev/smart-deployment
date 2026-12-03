import { readFile } from 'node:fs/promises';
import * as path from 'node:path';
import { parseReport } from '../../parsers/report-parser.js';
import { parseReportFolderShares } from '../../parsers/report-folder-parser.js';
import type { MetadataComponent } from '../../types/metadata.js';
import { scanMetadataFiles } from './scanner-runtime.js';

export async function scanReports(
  packagePath: string,
  errors: string[],
  shouldIgnore: (filePath: string) => boolean
): Promise<MetadataComponent[]> {
  const results = await Promise.all([
    scanMetadataFiles(packagePath, '**/reports/**/*.report-meta.xml', errors, 'Report', shouldIgnore, (filePath) =>
      parseReportComponent(packagePath, filePath)
    ),
    scanMetadataFiles(
      packagePath,
      '**/reports/**/*.reportFolder-meta.xml',
      errors,
      'ReportFolder',
      shouldIgnore,
      (filePath) => parseFolderComponent(packagePath, filePath)
    ),
  ]);
  return results.flat();
}

function componentName(packagePath: string, filePath: string, suffix: string): string {
  const segments = path.relative(packagePath, filePath).split(path.sep);
  const index = segments.indexOf('reports');
  if (index < 0 || !filePath.endsWith(suffix)) throw new Error('Expected report source directory and suffix');
  return segments
    .slice(index + 1)
    .join('/')
    .slice(0, -suffix.length);
}

async function parseReportComponent(packagePath: string, filePath: string): Promise<MetadataComponent> {
  const name = componentName(packagePath, filePath, '.report-meta.xml');
  const folder = name.slice(0, name.lastIndexOf('/'));
  if (!name.includes('/')) throw new Error('Report requires a folder-qualified source name');
  const facts = parseReport(await readFile(filePath, 'utf8'));
  // Public reports use a platform-owned container with no deployable folder definition.
  const dependencies = new Set<string>(folder === 'unfiled$public' ? [] : [`ReportFolder:${folder}`]);
  for (const reportType of facts.reportTypes) {
    dependencies.add(`ReportSchema:${encodeURIComponent(reportType)}`);
    if (/^[A-Za-z][\w]*__c$/.test(reportType)) dependencies.add(`ReportType:${reportType.slice(0, -3)}`);
  }
  for (const column of facts.columns) {
    dependencies.add(`ReportColumn:${encodeURIComponent(column.reportType)}:${encodeURIComponent(column.field)}`);
  }
  for (const formula of facts.formulas) {
    dependencies.add(
      `ReportFormula:${encodeURIComponent(name)}:${encodeURIComponent(formula.reportType)}:${encodeURIComponent(
        formula.name
      )}`
    );
  }
  return { name, type: 'Report', filePath, dependencies, dependents: new Set(), priorityBoost: 0 };
}

async function parseFolderComponent(packagePath: string, filePath: string): Promise<MetadataComponent> {
  const name = componentName(packagePath, filePath, '.reportFolder-meta.xml');
  const shares = parseReportFolderShares(await readFile(filePath, 'utf8'));
  const dependencies = new Set(
    shares.map((share) => `ReportFolderShare:${encodeURIComponent(share.type)}:${encodeURIComponent(share.principal)}`)
  );
  if (name.includes('/')) dependencies.add(`ReportFolder:${name.slice(0, name.lastIndexOf('/'))}`);
  return { name, type: 'ReportFolder', filePath, dependencies, dependents: new Set(), priorityBoost: 0 };
}
