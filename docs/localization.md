# Offline analysis messages

`analyze --locale es` localizes analysis progress, component/dependency/wave summaries,
saved-artifact instructions and the human-readable analysis failure prefix. Catalog
version 1 includes English (`en`), Spanish (`es`), French (`fr`), German (`de`),
Portuguese (`pt`) and Japanese (`ja`). It requires no network, AI service or credentials.

Locale precedence is `--locale`, the Salesforce project's `.smart-deployment.json`
`locale` value, `LC_ALL`, `LC_MESSAGES`, `LANG`, then English. Regional forms such as
`es_MX.UTF-8` and `pt-BR` select their language catalog. An unsupported or malformed
selected locale falls back to English; empty environment values are skipped.

```json
{ "locale": "es-MX" }
```

Metadata names, paths, command fragments, numbers and original provider errors are
interpolated unchanged. JSON result fields and enums, JSON failure messages, saved
plans and reports remain locale-independent. Raw diagnostics from parsers or
Salesforce and CLI help stay in their original language. Other commands are outside
this initial localized surface. Optional AI translation of unknown provider text is
not implemented or required.

To extend the catalogs, add a stable message ID in `src/i18n/catalogs.ts`, provide its
entry in all six languages, and preserve its interpolation tokens. Keep translations
in presentation code; domain behavior must not branch on locale. Run
`test/unit/i18n/messages.test.ts` and `test/unit/commands/analyze-locale.test.ts` to
check catalog parity, technical-value preservation, precedence and unchanged JSON.
