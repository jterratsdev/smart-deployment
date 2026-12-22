![Salesforce Cloud](https://cdn.prod.website-files.com/691f4b0505409df23e191b87/69416b267de7ae6888996981_logo.svg)

# CLI Reference

This reference describes the commands and flags currently implemented in the repository.

## `sf smart-deployment init`

Create a repo-level Smart Deployment configuration from the local Salesforce project structure.

Supported flags:

- `--source-path <path>`
- `--force`
- `--cache-enabled` / `--no-cache-enabled`
- `--validation-mode <strict|warn-only|local-only>`
- `--report-dir <path>`
- `--skip-tests`
- `--non-interactive`

Behavior:

- detects the nearest `sfdx-project.json` from the selected source path
- writes `.smart-deployment.json` at the Salesforce project root
- records source path, package directories, API version, cache defaults, CI preset defaults, and report directories
- refuses to overwrite an existing config unless `--force` is provided
- is deterministic and non-destructive; it does not deploy or validate metadata

## `sf smart-deployment analyze`

Analysis is offline by default. Add `--target-org <alias-or-username>` to verify external objects,
fields, tabs and matching rules against an authenticated org. JSON reports and saved plans retain
the reference graph and a `referenceResolutions` section with org, principal, API version and
observation evidence. A positive target observation never replaces a component included in the
local plan. Incomplete visibility or failed requests remain unknown, rather than proving absence.

Schema observations may include `boundReferences`, the concrete object and field identities behind
a report column or relationship path. Current, unambiguous target evidence can satisfy the alias,
but any bound definitions included in the local plan remain execution prerequisites. Conflicting
bindings keep the original reference unresolved. Report child joins require matching parent and
child describe evidence. A named child relationship and a custom lookup can be followed through
their exact schema names, including namespaced objects. A missing relationship name can resolve
through an exact `<Object>Id` field only when its sole target matches the object. A missing
`Name` field can bind to the single field marked `nameField` in that object's describe.
Joined columns also require matching Analytics report metadata. Junction projections retain the
intermediate foreign key and the exposed object's field. Audit fields cannot establish the
projected link. Multiple possible business links remain ambiguous.

Standard field translations retain their source token as `TranslationField:<object>:<token>`.
With a target org, the resolver compares that token with each standard field's exact API name
and its lowercase `<field>_<object>` alias. A unique match on the exact owner binds both the
object and field. Missing or ambiguous matches stay unresolved. Custom fields ending in `__c`
keep their direct field references.

Exact custom field names on a bound report table can resolve from the target schema. When the
field is also included locally, the report still depends on deploying that local field definition.

The scanner includes folder-qualified `Report` and `ReportFolder` components. Reports retain their
folder and custom report type dependencies. `ReportSchema`, `ReportColumn`, and `ReportFormula`
references identify schema, column, and formula prerequisites that still require resolution;
discovering a report does not prove it is ready to deploy. Folder sharing principals are retained
as `ReportFolderShare` references, and nested folders depend on their parents. Source sharing
settings are preserved.

During execution, the plugin can submit existing reports for native checkOnly validation
when Analytics cannot bind standard schema names, uppercase column aliases or standard
field paths in custom report types. Evidence applies only to the exact folder-qualified
report, source digest, target and principal. New reports, ambiguous results, custom field
paths, local report types, folder dependencies and unsupported formulas retain their checks.
Native validation does not grant permission to run a report.

Layout validation uses the owner from the layout identity and direct field and action
references from its XML. When target lookup returns a single unknown result, a successful
checkOnly of a temporary layout on the same owner can satisfy that layout's reference.
The proof is scoped to the source digest, org, principal and API version. Local definitions,
scope exclusions, custom field names, related lists and other consumers retain their own
checks. Failed validation or conflicting observations leave the reference unresolved.

`TopicsForObjects` settings are included with their source object names. The scanner requires
`entityApiName` to match the source identity and `enableTopics` to be a boolean. Both enabled
and disabled settings retain an object dependency; the plugin preserves their values.

`GlobalValueSet` files retain their source identities, labels and values. Decomposed custom
fields declaring `valueSetName` retain a prerequisite on that global value set, including
namespaced references. Inline field value definitions do not create this prerequisite.
Inventory and ordering do not infer target data migration or value inactivation behavior.

`RemoteSiteSetting` inventory includes active and inactive definitions, preserving their URLs
and protocol-security flags. The scanner validates required fields without contacting endpoints;
inventory does not prove endpoint availability or infer which Apex callouts use a setting.

`ContentAsset` inventory treats the `.asset` binary and `.asset-meta.xml` descriptor as one
component. Both files must exist and be included; partial ignores are rejected. Single
`Original` versions are supported, while version archives are rejected explicitly.
Network names retain exact `Network` prerequisites, including local definitions. Workspace,
email-template and insights-application relationships retain `ContentAssetLink` prerequisites.
Only the built-in `sfdc_asset_company_assets` workspace can resolve from an exact, unique target
`ContentWorkspace.DeveloperName` match with a valid library ID. This proves identity, not link
permissions or runtime access. Source visibility and sharing flags are preserved.

`Document` and top-level `DocumentFolder` definitions are inventoried with exact folder-qualified
identities. Documents retain folder prerequisites; manifests serialize folder members under
`Document`, matching SDR. Nested folders are explicitly unsupported. Shared folder access and
explicit sharing retain unresolved `DocumentFolderSharing` guards.
Document source selection pairs a `.document-meta.xml` descriptor with its uniquely matching
content file, including extensionless content. Missing or ambiguous content is rejected, and
rollback recognizes binary changes as changes to that document rather than a neighboring file.

`Group` and `PermissionSetGroup` definitions are included without changing their labels or
configuration. Permission set groups retain dependencies on every declared `PermissionSet`
and `MutingPermissionSet`. User memberships and assignments are outside this metadata inventory;
a retrieved permission set group status does not prove current target recalculation readiness.
External standard permission sets can be resolved by an exact target `PermissionSet` query
when the name and namespace match, `Type` is `Standard`, and `IsOwnedByProfile` is false.
Ambiguous or unavailable results remain unresolved. This lookup does not read or change
assignments, and local permission set definitions remain deployment prerequisites.

`ExperienceBundle` inventory includes each `.site-meta.xml` descriptor and its resource
directory as one component. Missing companions, malformed JSON, duplicate resource identities,
broken internal links and partially ignored bundles are rejected. Component references remain
explicit as `ExperienceComponent`; `ExperienceSiteContext` and `ExperienceConfiguration` retain
unverified network, template and component configuration requirements. These references block
execution until supported. A unique local Network and matching local Aura or LWC bundles
remain prerequisites. Existing sites can use native checkOnly validation of the descriptor
and complete JSON snapshot for supported platform components and configuration. A changed
snapshot invalidates that evidence. Component attributes and source files are preserved.

For Classic (`Aloha`) non-Visualforce email templates, the exact merge fields
`Receiving_User.Username` and `Sending_User.Name` retain `User` object/field prerequisites.
`Receiving_User.FirstName` conservatively requires both `User.FirstName` and `Contact.FirstName`,
because the recipient context varies between workflow and Experience Cloud emails.
Other fields, traversals and template contexts remain unresolved as before. This schema check
does not prove send-time merge behavior; template contents remain unchanged.

Arithmetic summary formulas using `:SUM`, `RowCount`, numeric constants, parentheses and
`+`, `-`, `*`, `/` retain dependencies on every summed report column. Unsupported syntax and
row-level formulas retain unresolved `ReportFormula` references. This extracts dependencies;
Salesforce deployment validation still checks formula validity and evaluation semantics.

The scanner also includes folder-qualified `Dashboard` and `DashboardFolder` components.
Classic and grid report components retain report dependencies and explicit column references.
Dashboard owners and running users (`DashboardUser`), columns (`DashboardReportColumn`),
navigation URLs (`DashboardNavigation`), and sharing principals (`DashboardFolderShare`)
require verification; discovering these files does not make them deployment-ready. Dashboard
folder User principals use the exact active-user check below. Dashboard user references resolve
only for an exact, unique active user whose Id matches the authenticated deployment principal.
Dashboard columns bind through an exact folder-qualified report inventory entry and matching
Analytics report Id and developer name, then use the existing report schema field checks.
An active summary formula or bucket declared uniquely in a local, non-joined report can
bind to that report. Its input fields remain prerequisites. Relative dashboard links of
the form `/01Z…` require an exact target ID and a top-level folder with an API name.
The destination remains a prerequisite when included locally. The plugin never rewrites
links. Other navigation URLs, unsupported shares and other dashboard users remain unresolved.
Nested folders retain parent dependencies, and the source definitions remain unchanged.

User folder-share references resolve only when an exact, unique active username is observed in
the target. Missing, inactive or ambiguous users and other sharing principal types remain
unresolved. The check does not create users or change folder access.

Reports in the platform-owned `unfiled$public` container retain their folder-qualified names
without requiring a deployable `ReportFolder`. Other folders retain their dependencies.

With a target org, standard and custom report type names can resolve through exact Analytics
schema identities. This does not satisfy local `ReportType` dependencies. Exact Analytics column
keys can resolve when their qualified field paths and terminal identities match object describes;
intermediate lookup fields and local terminal fields remain execution prerequisites. Ambiguous
paths, unverified custom lookup aliases and general polymorphic paths remain unresolved, as do unsupported formulas. The exact
`Owner.Name` alias can resolve when `OwnerId` has precisely User and Group targets and both Name
fields are verified; all three object definitions and both destination fields remain prerequisites.
Single-object generated schemas (`CustomEntity$Object__c`) require exact Analytics identity,
a unique primary identity column bound to that object's Id, and a matching object describe.
Their local object and field definitions remain prerequisites. A generated schema with one
`@Object__c.Lookup__c` join additionally requires that exact field to reference a single described
destination. Analytics paths using the custom field API name must identify that same path;
both objects and the lookup remain prerequisites. Arbitrary relationship aliases and multiple
generated joins remain unresolved.

Retrieved custom report root columns (`Object$Field`) can match Analytics `Object.Field` keys
only when the custom report identity and its root object match. The resulting field path still
requires object describe evidence and preserves local field dependencies. Joined table tokens
are not inferred from this root mapping. A joined table token can resolve separately when
both object describes and the custom report's table sequence and foreign keys prove the path,
and the resulting Analytics column has a verified field binding. The join objects and foreign
keys remain prerequisites; junction projections are not inferred by this mapping.

When Analytics omits a qualified path for a non-lookup field, its canonical entity field can
resolve only if the report's unique primary identity column proves the same root object.
The field must still exist in the object describe. Missing mappings and conflicting paths
remain unresolved.

An Analytics path through an unnamed standard child relation can resolve when its child object
and terminal entity match exactly, the parent describe exposes only one relation to that child,
and the child's unique foreign key targets only that parent. Both objects, the foreign key and
the terminal field remain prerequisites. Ambiguous child joins are not inferred.

Compound aliases (such as `Lead.FirstName` represented by `Lead.Name`) require an explicit
`compoundFieldName` match and a unique parent field in the target describe. Both local component
and parent field definitions remain prerequisites; field-name conventions alone are insufficient.
Direct component columns also retain their observed compound parent. Custom `__s` components,
including latitude and longitude, require an explicit `compoundFieldName` pointing to a unique
custom parent field; the suffix alone does not prove membership.

`start` and `validate` use the same resolution when a target is supplied. Real execution refreshes
target evidence before starting and checks its five-minute lifetime before each wave, including
after waits; resume verifies the persisted org/principal/API context. An unresolved prerequisite
blocks execution. Existing data-quality lifecycle restrictions still apply even when a matching
rule is present and active.

Apex reference cycles with explicit parser evidence of compatible compilation are kept in one
indivisible deployment unit. This does not authorize inheritance cycles, arbitrary mixed metadata
cycles or destructive operations. Type priority orders ready units; it does not override dependencies.

Analyze metadata without deploying.

Supported flags:

- `--source-path <path>`
- `--save-plan`
- `--plan-path <path>`
- `--use-ai`
- `--org-type <Production|Sandbox|Developer>`
- `--industry <value>`
- `--output <path>`
- `--format <json|html>`

Behavior:

- scans metadata and dependencies
- generates deployment waves
- can save a deployment plan to `.smart-deployment/deployment-plan.json`
- can write analysis reports in JSON or HTML
- when `--use-ai` is enabled, can apply inferred dependencies and AI priority weighting

## `sf smart-deployment plan explain`

Explain the local dependency graph and wave placement without deploying.

- `--source-path <path>` selects a Salesforce project source path; `--json` returns structured components, edges, unresolved references, provider decisions, and summary counts.
- `summary.unplacedComponentCount` counts scanned components without an assigned wave. If nonzero, `result.success` is `false` and the human output warns about the unplaced components.
- A resolved edge means its target was found among locally scanned components. An unresolved edge does not prove the component is absent from the target org; this command does not verify org preexistence.

## `sf smart-deployment start`

Analyze, build waves, and execute deployment.

For a target-aware preview, run
`sf smart-deployment start --dry-run --target-org myorg --verify-references`.
The plugin submits eligible sources to Salesforce for checkOnly validation and rebuilds
the waves with the resulting evidence. It does not execute deployment waves or run Apex
tests. Without this flag the preview may leave components unplaced until execution.
The report lists any remaining blockers. A successful reference check does not validate
the entire deployment package.

Use `--skip-identical DuplicateRule` to compare a metadata type with a fresh retrieve from
`--target-org`. Repeat the flag for additional types. Even in dry-run mode, comparison
reads the org using a temporary project. The source project stays unchanged.
Only standalone XML files in a direct metadata directory under `main/default` with
simple or dot-qualified API names are eligible. The type, full name, source path and
SHA-256 digest must match. References from other components in either graph keep the
definition in the plan. Changed, ambiguous and unsupported definitions retain their
normal deployment checks. A failed retrieve stops planning.

The JSON result includes `identicalMetadata` with the target identity, retrieve ID and
skipped component hashes. Rebuilding the plan repeats the comparison. Execution and
resume must verify the same org, user and API version even when all remaining dependencies
are local. Rebuild older plans that omitted metadata without recording the original target.
This option cannot be combined with rollback, destructive operations or commit scope.

Supported flags:

- `--target-org <org>`
- `--dry-run`
- `--validate-only`
- `--skip-tests`
- `--skip-identical <type>`
- `--verify-references`
- `--source-path <path>`
- `--report-dir <path>`
- `--allow-cycle-remediation`
- `--use-ai`
- `--org-type <Production|Sandbox|Developer>`
- `--industry <value>`

Behavior:

- scans metadata
- generates waves
- can execute real deployment through `SfCliIntegration`
- persists deployment state for `status` and `resume`
- writes deterministic JSON and HTML plan reports for `--dry-run` and `--validate-only`
- can attempt conservative cycle remediation for supported `ApexClass` cycles only
- `--dry-run` follows the real `start` orchestration path without executing the deploy, so it is the closest rehearsal of an actual deployment command run
- `--dry-run` writes `.smart-deployment/reports/start-dry-run/deployment-plan.json` and `.smart-deployment/reports/start-dry-run/deployment-plan.html` by default
- `--report-dir <path>` overrides the report output directory for CI artifact collection
- `--validate-only` keeps the command in the `start` command family, but stops short of real deployment execution
- `--destructive` keeps the normal analysis and wave generation path, then deletes components using per-wave `destructiveChanges` manifests in reverse wave order
- `--rollback-from <ref> --rollback-to <ref>` computes the Git delta between release boundaries, deletes metadata added in the later ref, and restores modified or deleted metadata from the earlier ref using normal deploy waves
- Field type, formula, and global value set migrations are not automatically planned by `start`. The read-only `assessFieldMigration` domain assessment requires an explicitly observed target field and a complete consumer inventory; it never edits Apex, Flow, or other metadata and is not yet connected to a CLI command. A blocked assessment must not be treated as authorization to delete a field. Back up data and review consumer changes and a separate pre-destructive deployment before attempting a field replacement.
- Metadata gap source detection recognizes explicit file suffixes and source directories only; unknown suffixes are not inferred as deployable Metadata API types. Known source aliases and manifest names share their registry vendor identity in gap results.
- release tags are the recommended rollback boundary, for example `--rollback-from v1.2.0 --rollback-to v1.2.1`

Important:

- a real deployment still requires `--target-org`
- `--allow-cycle-remediation` does not enable arbitrary source rewriting
- unsupported cycles still fail closed and require manual resolution

## `sf smart-deployment validate`

Validate the local wave plan without deploying.

Supported flags:

- `--target-org <org>`
- `--source-path <path>`
- `--use-ai`

Behavior:

- validates the scanned project structure and generated waves
- reports issues and summary data
- can enrich validation with AI wave analysis
- does not execute Salesforce deployment validation
- focuses on deployment readiness and risk reporting, not on rehearsing the full `start` command flow

Difference from `start --dry-run`:

- use `validate` when you want a diagnostic readiness check
- use `start --dry-run` when you want to exercise the real deployment command path without sending a deploy

## `sf smart-deployment status`

Show persisted deployment status.

Supported flags:

- `--target-org <org>`
- `--source-path <path>`

Behavior:

- reads local deployment state
- reports current wave, completed waves, remaining waves, and resumability
- includes AI metadata when present in state

## `sf smart-deployment resume`

Resume a failed deployment from persisted local state.

Supported flags:

- `--target-org <org>`
- `--source-path <path>`
- `--retry-strategy <standard|quick|validate-only>`

Behavior:

- loads failed deployment state
- rewrites state into a resumed form
- prepares the deployment to continue from the failed wave

## `sf smart-deployment config`

Manage repo-level Smart Deployment configuration.

Supported flags:

- `--source-path <path>`
- `--set <key=value>`
- `--get <key>`
- `--get-priority <MetadataType:Name>`
- `--set-priority <MetadataType:Name=priority>`
- `--set-llm-provider <agentforce|openai>`
- `--set-llm-model <name>`
- `--set-llm-endpoint <url>`
- `--set-llm-timeout <ms>`
- `--get-llm`
- `--list`

Behavior:

- reads and writes `.smart-deployment.json`
- stores metadata priority overrides
- stores default provider, model, endpoint, and timeout for AI services

## `sf smart-deployment retrieve`

Retrieve Salesforce metadata while enforcing `.forceignore` after the Salesforce CLI writes composite bundle contents.

Supported flags:

- `--source-path <path>`
- `--target-org <org>`
- `--metadata <type:name[,type:name]>`
- `--manifest <path>`
- `--wait <minutes>`
- `--strict-ignore`
- `--normalize-meta`
- `--json`

Behavior:

- runs `sf project retrieve start` with the selected metadata, manifest, target org, and wait options
- reloads `.forceignore` after retrieve and checks changed working-tree paths
- restores ignored bundle sub-paths for DigitalExperienceBundle, LightningComponentBundle, AuraDefinitionBundle, and any other ignored path visible in git status
- restores tracked paths with `git checkout HEAD -- <path>` and removes untracked protected paths created by retrieve
- prints restored protected paths in human output and returns `changedPaths`, `protectedPaths`, `restoredPaths`, and `normalizedPaths` in JSON output
- when `--strict-ignore` is provided, restores protected paths first and then fails if retrieve touched any ignored path
- when `--normalize-meta` is provided, formats DigitalExperience `*_meta.json` files with two-space JSON and a trailing newline before ignore restoration

Important:

- this command does not change Salesforce CLI retrieve behavior; it guards the local workspace after retrieve completes
- keep the project in a git repository so protected tracked paths can be restored from `HEAD`

## `sf smart-deployment ci-publish`

Build and optionally execute a coordinated CI publish plan for regular metadata, Agentforce authoring bundles, AI evaluations, Experience Cloud LWR sites, and OmniStudio DataPacks.

Supported flags:

- `--source-path <path>`
- `--since <git-ref>`
- `--target-org <alias-or-username>`
- `--dry-run`
- `--no-dry-run`
- `--auto-activate`
- `--resume`
- `--state-file <project-relative-jsonl-path>`
- `--json`

Behavior:

- phase 1 deploys regular metadata with `sf project deploy start`
- phase 1 excludes lifecycle-owned `Bot`, `BotVersion`, and `AiAuthoringBundle` metadata
- `GenAiPlannerBundle` remains in the regular metadata deploy path for employee-agent planner bundles
- phase 2 publishes changed `aiAuthoringBundles/<name>/` directories with `sf agent publish authoring-bundle -n <name> --skip-retrieve`
- phase 3 optionally emits activation commands only when `--auto-activate` is enabled
- phase 3 resolves the published Agentforce version from the preceding publish command before activation
- phase 4 deploys changed `AiEvaluationDefinition` files after source and target-org subject prechecks
- phase 5 publishes changed LWR sites with `sf community publish -n <site>`
- metadata deploy phases run from a temporary sanitized Salesforce project when `.forceignore` excludes files under package directories
- `--target-org` is passed through to Salesforce CLI commands and enables target-org subject lookup for AI evaluations
- `--dry-run` is enabled by default and prints/returns the plan without executing commands
- `--no-dry-run` executes non-skipped phase commands sequentially and stops at the first failed phase
- Agentforce execution persists version receipts, requires an explicit target org, and supports `--resume` for the unchanged plan; see [Agentforce resume](agentforce-resume.md) for state, locking and uncertain-outcome handling

## `sf smart-deployment ci preset`

Run the CI preset for deployment planning, validation-safe checks, deterministic report artifacts, and CI exit codes.

Supported flags:

- `--source-path <path>`
- `--target-org <alias-or-username>`
- `--report-dir <path>`
- `--validation-mode <strict|warn-only|local-only>`
- `--skip-tests`
- `--use-ai`
- `--org-type <Production|Sandbox|Developer>`
- `--industry <value>`
- `--json`

Behavior:

- runs the same local scan and wave planning path used by `start --dry-run`
- never executes a real Salesforce deployment
- writes `deployment-plan.json` and `deployment-plan.html`
- defaults reports to `.smart-deployment/reports/start-dry-run` under the scanned project root
- writes GitHub Actions outputs when `GITHUB_OUTPUT` is available:
  `deployment_plan_json`, `deployment_plan_html`, `deployment_report_dir`, `deployment_status`, and `deployment_exit_code`
- `strict` exits with code `2` when plan blockers are present
- `warn-only` emits the same artifacts but exits `0` for plan blockers
- `local-only` exits `0` for local planning blockers and avoids org-dependent validation expectations

## `sf smart-deployment impact`

Analyze git changes and report transitive deployment/test impact without deploying.

Supported flags:

- `--source-path <path>`
- `--base <git-ref>`
- `--head <git-ref>`
- `--working-tree`
- `--max-depth <number>`
- `--json`

Behavior:

- maps git changed files to metadata components
- supports ref comparison with `--base` and `--head`
- defaults to working-tree mode when refs are omitted
- includes staged, unstaged, and untracked files in working-tree mode
- reports directly changed components, transitive dependents, affected components, planned waves, and suggested Apex tests
- returns CI-friendly JSON with a stable `summary`, `changedComponents`, `transitiveDependents`, `affectedComponents`, `plannedWaves`, and `suggestedApexTests` shape
- never executes a Salesforce deployment

## `sf smart-deployment graph export`

Export dependency and deployment wave graphs for review or CI artifacts.

Supported flags:

- `--source-path <path>`
- `--report-dir <path>`
- `--output <path>`
- `--format <mermaid|dot|json|html>`
- `--use-ai`
- `--org-type <Production|Sandbox|Developer>`
- `--industry <value>`
- `--json`

Behavior:

- scans metadata and builds the same dependency graph and ordered deployment waves used by local planning
- writes the selected graph artifact to `.smart-deployment/reports/graph-export` by default
- `--report-dir <path>` changes the output directory and keeps the default filename for the selected format
- `--output <path>` writes to an exact file path and takes precedence over `--report-dir`
- JSON exports include components, dependency edges, wave grouping, cycle markers, isolated components, and summary counts for CI artifact review
- HTML exports embed the review table plus Mermaid, DOT, and JSON representations

## API request limits during reference verification

If Salesforce returns `REQUEST_LIMIT_EXCEEDED` while connecting to the target or verifying its identity, reference verification stops with an explicit API-limit error before native validation starts. Retry when API capacity is available. This error does not mean that metadata is missing or that the target org changed.

## Files Written By The CLI

- repo config: `.smart-deployment.json`
- init-generated defaults: source, cache, CI preset, and report directory settings in `.smart-deployment.json`
- saved plan: `.smart-deployment/deployment-plan.json`
- deployment runtime state: `.smart-deployment/deployment-state.json`
- CI preset reports: `.smart-deployment/reports/start-dry-run/deployment-plan.json` and `.smart-deployment/reports/start-dry-run/deployment-plan.html`
- graph exports: `.smart-deployment/reports/graph-export/dependency-graph.{mmd,dot,json,html}`
- temporary sanitized deploy project: operating-system temp directory, removed after the command finishes

The runtime state file is operational state, not source-of-truth configuration.

## Commit scope input

`--scope-commits` compares each merge commit against its first parent, so metadata introduced by a merge is included. Root commits include all their added source files.

`--scope-manifest` accepts a JSON story scope manifest, not a Metadata API `package.xml`. Use `scope.includedComponents` with exact `MetadataType:FullName` IDs for an explicit deployment boundary. For a `package.xml`, use `sf project deploy start --manifest <package.xml>`.
