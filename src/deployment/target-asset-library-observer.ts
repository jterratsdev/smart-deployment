import type { ReferenceEvidence, ReferenceResolution } from '../types/reference-resolution.js';

export type TargetAssetLibrary = { Id: string; DeveloperName: string };
export type TargetAssetLibraryLookup = () => Promise<TargetAssetLibrary[]>;
const REFERENCE = 'ContentAssetLink:workspace:sfdc_asset_company_assets';

/** Only the built-in asset library identity has a verified DeveloperName mapping. */
export function createTargetAssetLibraryObserver(
  lookup?: TargetAssetLibraryLookup
): (reference: string, evidence: ReferenceEvidence) => Promise<ReferenceResolution> {
  let request: Promise<TargetAssetLibrary[] | undefined> | undefined;
  return async (reference, evidence) => {
    const unknown: ReferenceResolution = {
      reference,
      evidence,
      status: 'target-unknown',
      reason: 'The exact built-in asset library identity was not verified.',
    };
    if (reference !== REFERENCE || !lookup) return unknown;
    request ??= lookup().catch(() => undefined);
    const records = await request;
    if (!Array.isArray(records)) return unknown;
    if (records.length > 1) return { ...unknown, status: 'ambiguous' };
    const record = records[0];
    if (
      record?.DeveloperName !== 'sfdc_asset_company_assets' ||
      !/^058[A-Za-z0-9]{12}(?:[A-Za-z0-9]{3})?$/.test(record.Id)
    )
      return unknown;
    return {
      reference,
      evidence,
      status: 'target-present',
      reason: 'Exact built-in asset library identity observed; link permissions and runtime access are not inferred.',
    };
  };
}
