type Fields = Record<string, unknown>;
function fields(value: unknown): Fields | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Fields) : undefined;
}
function only(value: Fields, keys: string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key));
}

function attributes(text: string): Map<string, string> | undefined {
  const values = new Map<string, string>();
  let rest = text;
  while (rest.trim()) {
    const match = /^\s+([a-z]+)\s*=\s*(?:"([^"<&]*)"|'([^'<&]*)')/.exec(rest);
    if (!match || values.has(match[1])) return undefined;
    values.set(match[1], match[2] ?? match[3]);
    rest = rest.slice(match[0].length);
  }
  return values;
}

function supportedTag(tag: string, text: string): boolean {
  const attrs = attributes(text);
  if (!attrs) return false;
  if (tag === 'meta')
    return attrs.size === 2 && attrs.get('name') === 'viewport' && /^[a-z\d=,. -]+$/i.test(attrs.get('content') ?? '');
  if (
    tag !== 'link' ||
    attrs.get('rel') !== 'stylesheet' ||
    [...attrs.keys()].some((key) => !['rel', 'href', 'media'].includes(key)) ||
    (attrs.has('media') && !['print', 'screen', 'all'].includes(attrs.get('media')!))
  )
    return false;
  const href = attrs.get('href') ?? '';
  return (
    /^\{\s*styles\/[A-Za-z][\w.-]*\.css\s*\}$/.test(href) ||
    /^\{\s*basePath\s*\}\/assets\/styles\/(?:[A-Za-z][\w-]*\/)*[A-Za-z][\w.-]*\.css\?\{\s*versionKey\s*\}$/.test(href)
  );
}

function supportedHead(markup: string): boolean {
  let rest = markup.replace(/<!--[\s\S]*?-->/g, '').trim();
  while (rest) {
    const title = /^<title>[^<&]*<\/title>/.exec(rest);
    const tag = /^<(meta|link)(\s[^<>]*?)\s*\/?>/.exec(rest);
    if (title) rest = rest.slice(title[0].length).trim();
    else if (tag && supportedTag(tag[1], tag[2])) rest = rest.slice(tag[0].length).trim();
    else return false;
  }
  return true;
}

/** Style placeholders refer to the stylesheet filename, not the content API name. */
export function parseDigitalAppStyles(json: string): string[] {
  const root = fields(JSON.parse(json));
  const body = fields(root?.contentBody);
  if (root?.type !== 'sfdc_cms__appPage' || typeof body?.headMarkup !== 'string') return [];
  const markup = body.headMarkup.replace(/<!--[\s\S]*?-->/g, '');
  return [...new Set([...markup.matchAll(/\{\s*styles\/([A-Za-z][\w.-]*\.css)\s*\}/g)].map((m) => m[1]))];
}

export function supportsNativeDigitalAppPage(descriptorJson: string, contentJson: string): boolean {
  const descriptor = fields(JSON.parse(descriptorJson));
  const root = fields(JSON.parse(contentJson));
  if (!descriptor || !root || descriptor.type !== 'sfdc_cms__appPage' || root.type !== descriptor.type) return false;
  if (
    !only(descriptor, ['apiName', 'type', 'path', 'parent']) ||
    (descriptor.parent !== undefined && descriptor.parent !== '')
  )
    return false;
  if (
    !only(root, ['type', 'title', 'urlName', 'contentBody']) ||
    typeof root.title !== 'string' ||
    (root.urlName !== undefined && typeof root.urlName !== 'string')
  )
    return false;
  const body = fields(root.contentBody);
  return Boolean(
    body &&
      only(body, ['currentThemeId', 'headMarkup', 'isLockerServiceEnabled', 'isRelaxedCSPLevel', 'templateName']) &&
      typeof body.currentThemeId === 'string' &&
      /^[A-Za-z]\w*$/.test(body.currentThemeId) &&
      typeof body.isLockerServiceEnabled === 'boolean' &&
      typeof body.isRelaxedCSPLevel === 'boolean' &&
      body.templateName === 'talon-template-byo' &&
      typeof body.headMarkup === 'string' &&
      supportedHead(body.headMarkup)
  );
}
