import type { ReferenceEvidence, ReferenceResolution } from '../types/reference-resolution.js';

export type TargetFolderUser = { Username: string; IsActive: boolean };
export type TargetFolderUserLookup = (username: string) => Promise<TargetFolderUser[]>;

export function createTargetReportFolderShareObserver(
  lookup?: TargetFolderUserLookup
): (reference: string, evidence: ReferenceEvidence) => Promise<ReferenceResolution> {
  const cache = new Map<string, Promise<TargetFolderUser[] | undefined>>();
  return async (reference, evidence) => {
    const unknown: ReferenceResolution = {
      reference,
      evidence,
      status: 'target-unknown',
      reason: 'Folder sharing principal was not verified as a unique active target user.',
    };
    const encoded = /^(?:ReportFolderShare|DashboardFolderShare):User:(.+)$/.exec(reference)?.[1];
    if (!encoded || !lookup) return unknown;
    let username: string;
    try {
      username = decodeURIComponent(encoded);
    } catch {
      return unknown;
    }
    if (!username.trim()) return unknown;
    let request = cache.get(username);
    if (!request) {
      request = lookup(username).catch(() => undefined);
      cache.set(username, request);
    }
    const users = await request;
    if (!Array.isArray(users)) return unknown;
    if (users.length > 1) return { ...unknown, status: 'ambiguous' };
    if (users.length !== 1 || users[0].Username !== username || users[0].IsActive !== true) return unknown;
    return {
      reference,
      status: 'target-present',
      evidence,
      reason: 'Exact active user exists in the target; source folder sharing settings are preserved.',
    };
  };
}
