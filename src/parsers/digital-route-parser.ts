type Fields = Record<string, unknown>;
function fields(value: unknown): Fields | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Fields) : undefined;
}
function only(value: Fields, keys: string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key));
}
export function parseDigitalRoute(json: string): { view: string; isNativeValidationSupported: boolean } | undefined {
  const root = fields(JSON.parse(json));
  if (root?.type !== 'sfdc_cms__route') return undefined;
  const body = fields(root.contentBody);
  if (!body || typeof body.activeViewId !== 'string' || !/^[A-Za-z]\w*$/.test(body.activeViewId))
    throw new Error('Invalid Digital Experience route activeViewId');
  const supported =
    only(root, ['type', 'title', 'urlName', 'contentBody']) &&
    only(body, ['activeViewId', 'configurationTags', 'pageAccess', 'routeType', 'urlPrefix']) &&
    Array.isArray(body.configurationTags) &&
    body.configurationTags.every((tag: unknown) => typeof tag === 'string') &&
    typeof body.pageAccess === 'string' &&
    ['UseParent', 'Public', 'RequiresLogin'].includes(body.pageAccess) &&
    typeof body.routeType === 'string' &&
    body.routeType.length > 0 &&
    typeof body.urlPrefix === 'string';
  return { view: body.activeViewId, isNativeValidationSupported: supported };
}
export function supportsNativeDigitalRoute(descriptorJson: string, contentJson: string): boolean {
  const descriptor = fields(JSON.parse(descriptorJson));
  return Boolean(
    descriptor &&
      descriptor.type === 'sfdc_cms__route' &&
      only(descriptor, ['apiName', 'type', 'path', 'parent']) &&
      (descriptor.parent === undefined || descriptor.parent === '') &&
      parseDigitalRoute(contentJson)?.isNativeValidationSupported
  );
}
