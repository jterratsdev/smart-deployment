type Fields = Record<string, unknown>;
function fields(value: unknown): Fields | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Fields) : undefined;
}

/** Native validation owns scalar semantics; reference-bearing extensions stay guarded. */
export function supportsNativeDigitalSite(descriptorJson: string, contentJson: string): boolean {
  const descriptor = fields(JSON.parse(descriptorJson));
  const root = fields(JSON.parse(contentJson));
  if (!descriptor || !root || descriptor.type !== 'sfdc_cms__site' || root.type !== descriptor.type) return false;
  if (
    Object.keys(descriptor).some((key) => !['apiName', 'type', 'path', 'parent'].includes(key)) ||
    (descriptor.parent !== undefined && descriptor.parent !== '')
  )
    return false;
  if (Object.keys(root).some((key) => !['type', 'title', 'urlName', 'contentBody'].includes(key))) return false;
  const body = fields(root.contentBody);
  return Boolean(
    body &&
      Object.keys(body).every((key) => ['authenticationType', 'geoBotsAllowed'].includes(key)) &&
      typeof body.authenticationType === 'string' &&
      ['AUTHENTICATED', 'AUTHENTICATED_WITH_PUBLIC_ACCESS_ENABLED', 'UNAUTHENTICATED'].includes(
        body.authenticationType
      ) &&
      (body.geoBotsAllowed === undefined || typeof body.geoBotsAllowed === 'boolean')
  );
}
