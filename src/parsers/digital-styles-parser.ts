type Fields = Record<string, unknown>;
function fields(value: unknown): Fields | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Fields) : undefined;
}
function only(value: Fields, keys: string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key));
}

export function parseDigitalStylesFile(
  descriptorJson: string,
  contentJson: string
): { fileName: string; size: number } | undefined {
  const descriptor = fields(JSON.parse(descriptorJson));
  const root = fields(JSON.parse(contentJson));
  if (!descriptor || !root || descriptor.type !== 'sfdc_cms__styles' || root.type !== descriptor.type) return undefined;
  if (
    !only(descriptor, ['apiName', 'type', 'path', 'parent']) ||
    (descriptor.parent !== undefined && descriptor.parent !== '')
  )
    return undefined;
  if (
    !only(root, ['type', 'title', 'urlName', 'contentBody']) ||
    typeof root.title !== 'string' ||
    !/^[A-Za-z][\w.-]*\.css$/.test(root.title)
  )
    return undefined;
  const body = fields(root.contentBody);
  const media = fields(body?.['sfdc_cms:media']);
  const source = fields(media?.source);
  if (
    !body ||
    !only(body, ['sfdc_cms:media']) ||
    !media ||
    !only(media, ['source']) ||
    !source ||
    !only(source, ['type', 'ref', 'size', 'mimeType']) ||
    source.type !== 'file' ||
    source.mimeType !== 'text/css' ||
    typeof source.ref !== 'string' ||
    !/^[A-Za-z0-9]{15}(?:[A-Za-z0-9]{3})?$/.test(source.ref) ||
    typeof source.size !== 'number' ||
    !Number.isSafeInteger(source.size) ||
    source.size < 0
  )
    return undefined;
  return { fileName: root.title, size: source.size };
}

/** This bounded subset has no external resource expressions; richer CSS keeps its guard. */
export function isSelfContainedDigitalCss(css: string): boolean {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  return !/[\\'"]|@import\b|[A-Za-z_-][\w-]*\(/i.test(text);
}
