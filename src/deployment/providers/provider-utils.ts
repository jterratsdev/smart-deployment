import * as path from 'node:path';
import type { MetadataComponent } from '../../types/metadata.js';
import type { ProviderContext } from './provider-contract.js';

export function findChangedNames(context: ProviderContext, pattern: RegExp): string[] {
  const names = new Set<string>();
  for (const changedPath of context.changedPaths) {
    const match = pattern.exec(normalizePath(changedPath));
    if (match?.[1]) {
      names.add(match[1]);
    }
  }
  return [...names].sort();
}

export function changedPathsFor(changedPaths: string[], segment: string): string[] {
  return changedPaths.filter((changedPath) => normalizePath(changedPath).includes(segment)).sort();
}

export function toComponentKey(component: MetadataComponent): string {
  return `${component.type}:${component.name}`;
}

export function normalizePath(filePath: string): string {
  return filePath.split(path.sep).join('/');
}

export function projectRelativePath(projectRoot: string, filePath: string): string {
  return normalizePath(path.isAbsolute(filePath) ? path.relative(projectRoot, filePath) : filePath).replace(
    /^\.\//u,
    ''
  );
}

export function withTargetOrg(args: string[], context: ProviderContext): string[] {
  if (!context.targetOrg) {
    return args;
  }

  return [...args, '--target-org', context.targetOrg];
}
