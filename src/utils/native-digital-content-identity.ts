const CONTENT_TYPES = new Set([
  'sfdc_cms__view',
  'sfdc_cms__themeLayout',
  'sfdc_cms__styles',
  'sfdc_cms__site',
  'sfdc_cms__route',
  'sfdc_cms__mobilePublisherConfig',
  'sfdc_cms__brandingSet',
  'sfdc_cms__appPage',
  'sfdc_cms__languageSettings',
]);

export type NativeDigitalContentIdentity = { workspace: string; contentType: string; apiName: string };

/** Shared admission boundary for source snapshots, native artifacts and consumer evidence. */
export function nativeDigitalContentIdentity(name: string): NativeDigitalContentIdentity | undefined {
  const match = /^(site\/[A-Za-z]\w*)\.(sfdc_cms__[A-Za-z]\w*)\/([A-Za-z]\w*)$/.exec(name);
  if (!match || !CONTENT_TYPES.has(match[2])) return undefined;
  return { workspace: match[1], contentType: match[2], apiName: match[3] };
}
