import type { ReferenceEvidence, ReferenceResolution } from '../types/reference-resolution.js';

export type TargetQuickActionLister = (owner?: string) => Promise<ReadonlyArray<{ name: string }>>;

/** Action definitions establish presence, not record-level action availability. */
export function createTargetQuickActionObserver(
  list: TargetQuickActionLister | undefined
): (reference: string, name: string, evidence: ReferenceEvidence) => Promise<ReferenceResolution> {
  const inventories = new Map<string, Promise<ReadonlyArray<{ name: string }> | undefined>>();
  const inventory = (owner?: string): Promise<ReadonlyArray<{ name: string }> | undefined> => {
    if (!list) return Promise.resolve(undefined);
    const key = owner ?? '';
    if (!inventories.has(key))
      inventories.set(
        key,
        list(owner).catch(() => undefined)
      );
    return inventories.get(key)!;
  };
  return async (reference, name, evidence) => {
    const unknown = (): ReferenceResolution => ({
      reference,
      status: 'target-unknown',
      reason: 'Action was not observed; visibility does not prove absence.',
      evidence,
    });
    if (!/^[A-Za-z_][\w]*(?:\.[A-Za-z_][\w]*)?$/.test(name)) return unknown();
    const owner = name.includes('.') ? name.slice(0, name.indexOf('.')) : undefined;
    const observe = async (objectName?: string): Promise<ReferenceResolution | undefined> => {
      const records = await inventory(objectName);
      const matches = records?.filter((record) => record.name === name) ?? [];
      if (matches.length === 0) return undefined;
      return {
        reference,
        status: matches.length === 1 ? 'target-present' : 'ambiguous',
        reason:
          matches.length === 1
            ? 'Exact action identity observed; record-level availability is a separate check.'
            : 'Multiple action identities were returned.',
        evidence: {
          ...evidence,
          source: `/services/data/v${evidence.apiVersion}/${objectName ? `sobjects/${objectName}/` : ''}quickActions`,
        },
      };
    };
    return (await observe()) ?? (owner ? await observe(owner) : undefined) ?? unknown();
  };
}
