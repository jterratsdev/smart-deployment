import type { ReferenceEvidence, ReferenceResolution } from '../types/reference-resolution.js';

export type TargetFolderUser = { Id?: string; Username: string; IsActive: boolean };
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
      reason: 'User reference was not verified against the required active target identity.',
    };
    const isDashboardUser = reference.startsWith('DashboardUser:');
    const encoded = isDashboardUser
      ? /^DashboardUser:(.+)$/.exec(reference)?.[1]
      : /^(?:ReportFolderShare|DashboardFolderShare):User:(.+)$/.exec(reference)?.[1];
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
    if (isDashboardUser && (!evidence.principal || users[0].Id !== evidence.principal)) return unknown;
    return {
      reference,
      status: 'target-present',
      evidence,
      reason: isDashboardUser
        ? 'Exact active dashboard user is the authenticated deployment principal; source execution identity is preserved.'
        : 'Exact active user exists in the target; source folder sharing settings are preserved.',
    };
  };
}
