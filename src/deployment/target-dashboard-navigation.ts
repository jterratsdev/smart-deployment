import type { ReferenceEvidence, ReferenceResolution } from '../types/reference-resolution.js';
export type DashboardDestination = {
  Id: string;
  DeveloperName: string;
  Folder?: { DeveloperName: string; ParentId: string | null } | null;
};
export type DashboardLookup = (id: string) => Promise<{ records: DashboardDestination[]; done: boolean }>;

export async function observeDashboardNavigation(
  reference: string,
  lookup: DashboardLookup | undefined,
  evidence: ReferenceEvidence
): Promise<ReferenceResolution> {
  const unknown: ReferenceResolution = {
    reference,
    status: 'target-unknown',
    reason: 'Dashboard navigation destination could not be verified.',
    evidence,
  };
  const id = /^DashboardNavigation:%2F(01Z[A-Za-z0-9]{12}(?:[A-Za-z0-9]{3})?)$/.exec(reference)?.[1];
  if (!id || !lookup) return unknown;
  const result = await lookup(id);
  if (!result.done || result.records.length !== 1) return unknown;
  const row = result.records[0];
  if (
    !/^01Z[A-Za-z0-9]{15}$/.test(row.Id) ||
    !row.Id.startsWith(id) ||
    row.Folder?.ParentId !== null ||
    !row.DeveloperName ||
    !row.Folder.DeveloperName ||
    ![row.DeveloperName, row.Folder.DeveloperName].every((name) => /^[A-Za-z]\w*$/.test(name))
  )
    return unknown;
  return {
    reference,
    status: 'target-present',
    reason: 'Verified dashboard ID and folder against the target org.',
    evidence,
    boundReferences: ['Dashboard:' + row.Folder.DeveloperName + '/' + row.DeveloperName],
  };
}
