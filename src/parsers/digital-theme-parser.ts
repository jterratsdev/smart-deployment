type Fields = Record<string, unknown>;

function fields(value: unknown): Fields | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Fields) : undefined;
}

function only(value: Fields, keys: string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key));
}

function contentId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z]\w*$/.test(value);
}

/** Undefined retains the opaque guard for content shapes we do not yet interpret. */
export function parseDigitalThemeLinks(descriptorJson: string, contentJson: string): string[] | undefined {
  const descriptor = fields(JSON.parse(descriptorJson));
  const root = fields(JSON.parse(contentJson));
  if (!descriptor || !root || descriptor.type !== 'sfdc_cms__theme' || root.type !== descriptor.type) return undefined;
  if (
    !only(descriptor, ['apiName', 'type', 'path', 'parent']) ||
    (descriptor.parent !== undefined && descriptor.parent !== '')
  )
    return undefined;
  if (
    !only(root, ['type', 'title', 'urlName', 'contentBody']) ||
    typeof root.title !== 'string' ||
    (root.urlName !== undefined && typeof root.urlName !== 'string')
  )
    return undefined;
  const body = fields(root.contentBody);
  if (
    !body ||
    !only(body, ['activeBrandingSetId', 'definitionName', 'layouts']) ||
    !contentId(body.activeBrandingSetId) ||
    body.definitionName !== 'byo' ||
    !Array.isArray(body.layouts)
  )
    return undefined;
  const layouts = body.layouts.map(fields);
  if (
    !layouts.length ||
    layouts.some(
      (layout) =>
        !layout ||
        !only(layout, ['layoutId', 'layoutType']) ||
        !contentId(layout.layoutId) ||
        !['Inner', 'ServiceNotAvailable'].includes(String(layout.layoutType))
    )
  )
    return undefined;
  if (!layouts.some((layout) => layout!.layoutType === 'Inner')) return undefined;
  return [
    `sfdc_cms__brandingSet/${body.activeBrandingSetId}`,
    ...layouts.map((layout) => `sfdc_cms__themeLayout/${String(layout!.layoutId)}`),
  ];
}
