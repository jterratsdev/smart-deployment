type Fields = Record<string, unknown>;
function fields(value: unknown): Fields | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Fields) : undefined;
}

/** Structural local links only; the complete publisher configuration remains guarded. */
export function parseDigitalMobileRoutePaths(json: string): string[] {
  const root = fields(JSON.parse(json));
  if (root?.type !== 'sfdc_cms__mobilePublisherConfig') return [];
  const menu = fields(fields(root.contentBody)?.nativeTabMenu);
  if (!Array.isArray(menu?.menuItems)) return [];
  return [
    ...new Set(
      menu.menuItems.flatMap((item: unknown) => {
        const url = fields(item)?.targetUrl;
        return typeof url === 'string' && url.startsWith('/') && !url.startsWith('//') ? [url.split(/[?#]/)[0]] : [];
      })
    ),
  ];
}

export function parseDigitalRoutePath(json: string): string | undefined {
  const root = fields(JSON.parse(json));
  if (root?.type !== 'sfdc_cms__route') return undefined;
  const prefix = fields(root.contentBody)?.urlPrefix;
  return typeof prefix === 'string' ? `/${prefix}` : undefined;
}
