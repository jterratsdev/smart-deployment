# Selecting Apex tests

Wave test selection uses existing scanned test classes. It never invents a class
name to pass to Salesforce. Selection prefers class-level `@IsTest(testFor=...)`
targets, then parsed references to the wave's Apex classes or trigger handlers,
then an exact naming match among known test classes. An explicit parser result of
`isTest: false` prevents a production class with “Test” in its name from being selected.

Projects can set `testClassPattern` in `.smart-deployment.json`, for example:

```json
{ "testClassPattern": "{name}_Test" }
```

The template must contain `{name}` and produce a valid Apex class name. The setting
is retained in deployment state and the plan fingerprint for resume. A candidate
must still exist in the scanned test inventory. If a wave's Apex coverage cannot
be established from that inventory, execution uses `RunLocalTests` rather than
guessing test names or adding unrelated source to a scoped deployment.

The parser is bounded lexical analysis, not the Apex compiler. `testFor` extraction
ignores comments and string literals; Salesforce remains the authority for annotation
availability and compilation. This change does not enable beta `RunRelevantTests`.
