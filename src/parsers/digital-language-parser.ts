type Fields = Record<string, unknown>;
function fields(value: unknown): Fields | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Fields) : undefined;
}
function only(value: Fields, keys: string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key));
}

function supportedLanguage(value: unknown): boolean {
  const language = fields(value);
  return Boolean(
    language &&
      only(language, ['locale', 'label', 'isActive', 'isAuthoringOnly']) &&
      typeof language.locale === 'string' &&
      typeof language.label === 'string' &&
      typeof language.isActive === 'boolean' &&
      typeof language.isAuthoringOnly === 'boolean'
  );
}

/** Native validation owns locale support and consistency; reference-bearing extensions remain guarded. */
export function supportsNativeDigitalLanguages(descriptorJson: string, contentJson: string): boolean {
  const descriptor = fields(JSON.parse(descriptorJson));
  const root = fields(JSON.parse(contentJson));
  if (!descriptor || !root || descriptor.type !== 'sfdc_cms__languageSettings' || root.type !== descriptor.type)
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
  return Boolean(
    body &&
      only(body, ['languages', 'defaultLocale']) &&
      typeof body.defaultLocale === 'string' &&
      Array.isArray(body.languages) &&
      body.languages.every(supportedLanguage)
  );
}
