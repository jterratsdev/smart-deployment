import { loadRepoConfig } from '../config/repo-config.js';
import { SfdxProjectDetector } from '../scanner/sfdx-project-detector.js';
import { resolveLocale } from './messages.js';
import type { SupportedLocale } from './catalogs.js';

export async function resolveCommandLocale(explicit?: string, sourcePath?: string): Promise<SupportedLocale> {
  if (explicit) return resolveLocale({ explicit });
  const project = await SfdxProjectDetector.detect(sourcePath ?? process.cwd());
  const config = await loadRepoConfig(project.projectRoot || sourcePath);
  return resolveLocale({ project: config.locale });
}
