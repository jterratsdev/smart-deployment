type Fields = Record<string, unknown>;
function fields(value: unknown): Fields | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Fields) : undefined;
}
function only(value: Fields, keys: string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key));
}

const STYLE_KEY =
  /(?:Color(?:\d*|Checked)|Font(?:Size|Style|Weight)?|LetterSpacing|LineHeight|TextDecoration(?:Focus|Hover)?|TextTransform|Border(?:Radius|Width)|Padding(?:Desktop|Mobile|Top|Left|Right|Bottom)?|SpacerSize(?:Desktop|Mobile)|ContentWidth(?:Desktop|Mobile))$/;
const STYLE_VALUES = [
  /^#[a-f\d]{3,8}$/i,
  /^-?\d+(?:\.\d+)?(?:px|rem|em|%)?$/,
  /^var\(--dxp-[a-z][a-z\d-]*\)$/,
  /^rgba?\(\s*\d+(?:\.\d+)?(?:\s*,\s*\d+(?:\.\d+)?){2,3}\s*\)$/,
  /^(?:normal|none|bold|italic|underline|uppercase|lowercase|capitalize)$/,
];

function supportedValue([key, value]: [string, unknown]): boolean {
  if (key === 'SiteLogo' || key === '_SiteLogoUrl') return value === '';
  return (
    /^[A-Za-z_]\w*$/.test(key) &&
    STYLE_KEY.test(key) &&
    typeof value === 'string' &&
    STYLE_VALUES.some((pattern) => pattern.test(value))
  );
}

/** Native validation owns scalar styling semantics; asset-bearing values retain their guard. */
export function supportsNativeDigitalBranding(descriptorJson: string, contentJson: string): boolean {
  const descriptor = fields(JSON.parse(descriptorJson));
  const root = fields(JSON.parse(contentJson));
  if (!descriptor || !root || descriptor.type !== 'sfdc_cms__brandingSet' || root.type !== descriptor.type)
    return false;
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
  const values = fields(body?.values);
  return Boolean(
    body &&
      only(body, ['brandingSetType', 'definitionName', 'values']) &&
      body.brandingSetType === 'APP' &&
      body.definitionName === 'talon-template-byo:branding' &&
      values &&
      Object.entries(values).every(supportedValue)
  );
}
