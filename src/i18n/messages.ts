import { CATALOGS, ENGLISH_MESSAGES, type MessageCatalog, type MessageId, type SupportedLocale } from './catalogs.js';

export type LocaleOptions = {
  explicit?: string;
  project?: string;
  environment?: Partial<Pick<NodeJS.ProcessEnv, 'LC_ALL' | 'LC_MESSAGES' | 'LANG'>>;
};

export type MessageValues = {
  count?: number;
  components?: number;
  dependencies?: number;
  path?: string;
  format?: string;
  error?: string;
};

export function resolveLocale(options: LocaleOptions = {}): SupportedLocale {
  const env = options.environment ?? process.env;
  const candidate = [options.explicit, options.project, env.LC_ALL, env.LC_MESSAGES, env.LANG].find(
    (value) => typeof value === 'string' && value.trim().length > 0
  );
  if (!candidate || !/^[a-z]{2,3}(?:[-_][a-z]{2}|[-_]\d{3})?(?:\.[a-z0-9-]+)?(?:@[a-z0-9-]+)?$/i.test(candidate))
    return 'en';
  const locale = candidate.toLowerCase().split(/[-_.@]/)[0];
  return Object.hasOwn(CATALOGS, locale) ? (locale as SupportedLocale) : 'en';
}

export type Translator = (id: MessageId, values?: MessageValues) => string;

export function createTranslator(locale: SupportedLocale, overrides?: Partial<MessageCatalog>): Translator {
  const catalog = overrides ?? CATALOGS[locale];
  return (id: MessageId, values: MessageValues = {}): string =>
    (catalog[id] ?? ENGLISH_MESSAGES[id]).replace(/\{([a-z]+)\}/gi, (placeholder: string, key: string) => {
      const value = Object.hasOwn(values, key) ? values[key as keyof MessageValues] : undefined;
      return value === undefined ? placeholder : String(value);
    });
}
