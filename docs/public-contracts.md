# Public contract readiness

The package is still a 1.x release. These artifacts do not declare a stable 2.0
provider API or compatibility matrix.

| Surface                     | Current contract                                                                                    | Remaining work before 2.0                                                               |
| --------------------------- | --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Release report              | Version 1.1, `schemas/release-report-1.1.schema.json`; additive fields permitted                    | Preserve representative 1.0 fixtures and test upgrade/rollback consumers                |
| Capability evidence catalog | Version 1.0, generated from the registry                                                            | Universal admission rules and evidence-backed support classifications                   |
| Doctor                      | Version 1.0 result with stable check IDs and statuses                                               | Provider/plugin versions, canonical remote and dependency readiness                     |
| Analyze                     | Existing JSON result preserved across human locales                                                 | Version the entire CLI result envelope and publish schema                               |
| Provider planning           | Typed internal contract and central registry in `src/deployment/providers/`                         | Detect/validate/execute/resume/rollback/report lifecycle contract and conformance suite |
| Agentforce execution        | Versioned local receipts bound to org/plan/source; confirmed-command resume and explicit activation | Remote reconciliation, rollback procedures and live lifecycle evidence                  |

The release-report schema describes the nested report artifact, not the Salesforce
CLI wrapper or raw deployment result. Tests validate real builder output and reject
translated enums, incompatible versions and malformed nested records. Additive
fields remain allowed for 1.x compatibility. The existing CLI does not provide the
`schema:generate` or `snapshot:generate` commands; explicit schema and command
regressions are used instead of claiming those tools ran successfully.

The capability catalog indexes registered evidence, not all existing implementation.
An `absent` dimension means evidence has not been registered; scanners, parsers or
fixtures can already exist for that type. Complete the evidence records before using
the catalog to make product support or deployment admission decisions.

Runtime declarations: `package.json` currently requires Node >=20. The metadata
baseline is API 67.0. Synthetic API 66/67/68 fixtures test local parsing, evidence
resolution and scheduling; they do not establish real-org deployment support.
Salesforce CLI/provider version ranges and a multi-Node installation matrix remain
unverified. Provider availability depends on installed CLI plugins and target org.

Wave planning contracts a strongly connected group into one indivisible deployment
unit when every internal edge has parser evidence explicitly declaring
`same-transaction-allowed`, including groups containing different metadata types.
Missing, unknown, conflicting, or strict ordering constraints keep the cycle blocked;
dependency priority never overrides these constraints. External prerequisites must
precede the group, consumers follow it, and a group exceeding the wave component
limit is rejected rather than split. This scheduling capability does not declare
all mixed-type Salesforce cycles compatible: parsers must establish the execution
semantics of each relationship before it can qualify.

A site DigitalExperienceBundle and its locally included DigitalExperienceConfig
form one transaction unit when the config's parsed `space` identifies that workspace.
The scanner records both directions with explicit same-transaction permission;
duplicate configs for one workspace are scan errors. Filenames alone do not establish
the link. For a site config containing only label, space and site.urlPathPrefix,
the parsed label identifies a strict Network prerequisite that precedes this unit.
Unknown config fields, unsupported site shapes and non-site workspaces retain the
site-context validation guard. Workspace and unsupported content configuration guards remain required.

Site theme content with the standard `byo` definition, a branding API name and
Inner/ServiceNotAvailable layout links records explicit dependencies on those
content items in the same workspace. Missing targets remain unresolved. This
bounded parser supports only `_meta.json` plus `content.json`, with no descriptor
parent or unknown fields; variants, other definitions and unsupported shapes retain
the content configuration guard. Native deployment still validates theme semantics.
Views and theme layouts also record component definitions from their nested component
and region trees. `c:` definitions bind to local LightningComponentBundle identities;
other namespaces retain ExperienceComponent references. These structural links do not
resolve the content configuration guard or interpret arbitrary component attributes.
Each site view depends on the single locally included app page in its workspace;
the app page's parsed `currentThemeId` identifies its theme, whose layout links
preserve the layout prerequisites transitively. Missing or ignored app pages retain
an unresolved app-page reference; multiple app pages are scan errors. Filenames and
app pages from another workspace cannot establish this binding.

Apex `extends` and `implements` references declare `compile-order`: the compiler
must resolve the hierarchy, but the parent does not require a separate deployment.
A cycle can include these edges only between Apex classes and only if the internal
`compile-order` subgraph is acyclic. Mutual ordinary references can therefore share
a transaction with a valid inheritance hierarchy, while circular inheritance remains
blocked. Dynamic instantiation retains its prior-existence constraint. Duplicate
references preserve compilation ordering and cannot erase unknown or stricter facts.

Real deployment execution can validate unresolved namespaced FlexiPage component
references through native Metadata API checkOnly with NoTestRun. It uses temporary
new page identities and requires complete success for every submitted page and the
expected principal. Proof is bound to the consumer, exact SHA-256 source digest,
org, principal, API version and freshness window. It never resolves the same symbol
for another consumer or replaces included local definitions, fields or other
prerequisites. Source is checked again before waves; expired proof is revalidated.
The complete context is rebuilt to retain normal wave actions and ordering.
Dry-run, validate-only and destructive operations do not perform this validation.
Native page validation is not an actual deployment or a substitute for deployment tests.
The same source-bound checkOnly path can validate an existing site workspace descriptor
under its exact identity. Eligibility requires only label/description, empty folder
shares and standard `sfdc_cms__` module settings; unknown shapes and custom modules
remain blocked. Native success must cover the exact existing workspace and principal.
Only that descriptor's workspace-configuration guard is resolved. Content guards,
Network and local config prerequisites remain, and descriptor hashes are rechecked
before waves. This does not prove creation of a new site or validate its contents.
Existing site views and theme layouts can additionally use native checkOnly with
their exact two-file content item and workspace descriptor. Proof covers the SHA-256
snapshot of all three files and resolves only that consumer's content guard and
namespaced ExperienceComponent references. Local LWC, app, theme and workspace
prerequisites remain. Extra resources, nonempty descriptor parents, data providers,
component variations and unknown structural fields retain their guards. Adding a
resource or changing any snapshot file invalidates proof. Native success must identify
the existing content and workspace; it does not establish new-site creation support.
Existing stylesheet items can use the same proof when their descriptor and media
metadata identify exactly one local CSS file. The payload filename, declared byte
size and exact resource inventory must match; its content participates in the
source digest and is copied into the native request. Native success alone cannot
prove payload inclusion: a live negative control accepted metadata with a missing
CSS file. Imports, quoted resource expressions, escapes and CSS functions remain
unsupported by this bounded self-contained stylesheet admission rule.
The site's `sfdc_cms__site` content can use exact-source native validation when its
body contains only a recognized authenticationType and optional boolean geoBotsAllowed.
Reference-bearing extensions such as webApp, unknown fields, descriptor parents and
extra resource files remain guarded. This validates the existing configuration without
rewriting authentication settings or removing the workspace prerequisite.
Routes preserve the explicit activeViewId as a same-workspace view prerequisite and
depend on the workspace's unique local site settings for access context. Missing
views remain unresolved; absent or ambiguous site settings retain a site guard.
Two-file routes containing only activeViewId, configurationTags, pageAccess, routeType
and urlPrefix can use exact-source native configuration proof. That proof never
removes view or site dependencies; unknown fields and descriptor parents stay guarded.
Mobile Publisher local menu URLs bind to included routes by exact workspace and
parsed urlPrefix. Query strings and fragments do not change the route path; external
URLs are not local route identities. Missing or ignored routes retain unresolved URL
references, and duplicate matches are scan errors. Labels and route filenames do not
establish this relationship. The publisher configuration guard remains independently required.
The same consumer-bound validation covers `IsProtected`, `CreatedById` and
`LastModifiedById` references in Custom Metadata layouts, and `ProfilePhotoId` and `BannerPhotoId` in
User layouts. Temporary layout names preserve the owning `__mdt` or `User` object.
Successful validation proves only that exact layout configuration; it does not
establish SOQL field availability. Other layout fields and local object/field
prerequisites remain unchanged.

Case layouts can similarly prove the built-in `Case.CaseComment` and
`Case.ChangeStatus` quick actions through exact-source native checkOnly. Temporary
names retain the Case owner. Included local action definitions remain prerequisites;
proof does not resolve unknown actions or references from other consumers.

Classic (`uiType=Aloha`, non-Visualforce) registration templates recognize exact
runtime merge fields: `HeadlessAuth.FirstName/LastName/Username`, `Verification.Code`,
`EmailVerify.Url`, `Pwdless_New_User.FirstName/Username` and `ChgEmailVer.OldEmail/NewEmail/Url`.
These transaction values do not create SObject prerequisites. Template source and
parsed merge fields remain intact. Unknown fields, relationship traversals, custom
objects and other template contexts retain their normal dependencies.

For a `ReportTypeColumn` absent from Data API describe, Analytics can establish a
standard scalar column on the report's standard root object. The report type identities,
root join and exact column key, entity binding and qualified path must all agree;
custom, lookup, joined-child, missing or ambiguous columns do not use this fallback.
This evidence applies only to the report column, not generic field or Apex access.
Included local object/field definitions remain prerequisites; excluded local
definitions cannot be replaced with target evidence.

An unnamed standard lookup alias on that same root can bind to its display name
when Analytics identifies the exact `<root>.<alias>.Name` column and lookup owner,
Data API confirms a unique `<alias>Id` reference to that owner, and the owner's
unique name field is `Name`. Both the lookup and name field remain prerequisites.
Missing descriptions, polymorphic targets and ambiguous bindings stay unresolved.

For a standard root lookup explicitly marked `isLookup` by Analytics, the root
may have joined child tables and the lookup key may be absent from Data API.
The exact report identity, root, qualified column, target entity and target name
field must still agree. The metadata alias and its conventional `Id` spelling
are retained as conservative local prerequisites, not evidence that either is a
Data API field. Conflicting observed keys remain unresolved. This fallback does
not resolve columns on joined child tables or generic field references.

Joined-table report columns have a separate fallback after the table binder has
proved every relationship and projection. Exact Analytics table aliases and
column identities can establish standard scalar fields on either the physical
table or its projected entity. Lookup display columns additionally require an
observed, unambiguous lookup key and target name field. All verified join keys,
projection keys and local fields remain prerequisites; generic field availability
is not inferred from these report-specific observations.

Type-qualified report lookup aliases such as `Assignee.User` and `Assignee.Group`
require the exact Analytics display column, an unambiguous Data API relationship
whose `referenceTo` includes the selected type, and that type's observed name
field. Duplicate target names in `referenceTo` do not create duplicate fields;
duplicate relationship fields or Analytics columns remain ambiguous. The lookup
key, selected target field and all table joins remain local prerequisites.

A terminal standard `Activities` report join can bind the synthetic Activity table
to Task and Event only when both concrete joins match the Analytics `What` or `Who`
key and the parent's child relationships. Exact Activity columns retain their
concrete fields; custom Activity fields must exist on both objects. Display lookups
verify every concrete target, including the standard Who and Owner unions.
`IsTask` is a report discriminator. The exact `ActivityTimeOnly` time alias retains
ActivityDate and Event's ActivityDateTime/IsAllDayEvent inputs. This does not establish
an Activity Data API object or arbitrary synthetic fields.

The exact `PrimaryPartnerAccount.Name` report alias on a verified Opportunity
projection requires the OpportunityPartner child join, OpportunityId, AccountToId,
IsPrimary and Account.Name. These remain prerequisites; Opportunity.PartnerAccountId
is not used as a substitute for the primary partner relationship.

Session report columns can project `BotDefinition.MasterLabel` through the observed
ConversationDefinition and BotDefinition lookup path, or concrete ConvDefSessionMetric
fields through the verified ConvDefSessionMetrics child join. Exact report identities,
root, column path and entity binding are required. Join keys, terminal fields and
local root aliases remain prerequisites; no generic session field is inferred.

Profile and PermissionSet dependency extraction maps the exact metadata permission
name `Case.ClosedOnCreate` to `Case.IsClosedOnCreate`. Parsed grant names and source
XML remain unchanged; other objects, custom fields and generic field references
are not rewritten. The resulting dependency still requires local or target evidence.
Permission metadata's `Idea.Attachment` uses a distinct `PermissionField` reference:
exact FieldDefinition identity plus an existing enabled FieldPermissions grant
can establish target availability for permissions without establishing SOQL access.
Missing, incomplete or failed observations remain unresolved. Any included local
field remains a prerequisite, and excluding a bound local field from deployment
scope cannot be compensated by an existing target grant.

ExternalServiceRegistration source files are inventoried with exact manifest identities.
The scanner retains namedCredential and namedCredentialReference prerequisites without
rewriting schemas, operations, status or runtime version. ID bindings, catalog assets
and providers requiring additional dependency interpretation fail with scan errors.
Native validation remains responsible for schema and operation compatibility.
NamedCredential target identity can be verified independently; this does not prove
authentication or endpoint access, and local credential edges remain scheduled.

Flow External Services actions retain `ExternalServiceAction:<exact-action-name>`
prerequisites, distinct from Apex classes. A qualified `Service.operation` also
retains `ExternalServiceRegistration:Service`; unqualified names remain unresolved
without guessing an owner. Empty external action names fail parsing. Detection
alone does not establish operation availability, input/output compatibility, or
registration deployment support; these prerequisites remain blocking until resolved.
Target resolution uses an exact External Services action GET response with the
matching name, `EXTERNAL_SERVICE` type, `invalidAction: false`, and no action error.
Registration identity is checked independently through Metadata API inventory.
Unavailable, malformed, mismatched, or inaccessible responses remain unknown;
registration presence alone never proves action availability. Evidence is scoped
to the authenticated org/principal/API version and does not replace a local
registration included in the deployment graph. Action presence does not validate
the Flow's parameter mappings or admit unsupported local registration inventory.

Dynamic SOQL preflight distinguishes an unavailable Data API object schema from a
field absent in a successful describe. A structured CLI `NOT_FOUND` blocks with
the consumer and prerequisite identities and asks for API-context/access review;
it does not establish a missing field or trigger a Tooling API fallback. Other CLI
failures still propagate. API provenance for configured query strings remains an
unresolved limitation unless an explicit supported declaration is available.

For decomposed custom metadata records, a sibling text field definition whose
description and inline help both begin `SOQL query for Tooling API` declares a
Tooling query. Missing, contradictory or negated declarations do not opt in.
The scanner emits `ToolingField:<object>.<field>` and retains the declaring
CustomField prerequisite. These identities resolve only through the authenticated
Tooling object describe with exact owner/field matches, using a separate cache
from Data API. Missing schema or fields remain unresolved. This proves schema
prerequisites, not runtime query validity (including single-row Metadata limits).

Report-type join references emitted by the scanner use
`ReportTypeRelationship:<reportType>:<tablePath>` so Analytics evidence is scoped to
the correct report definition. Legacy `ReportTypeRelationship:<tablePath>` references
still support directly described relationships, but cannot infer report-specific
junction projections. Projection bindings retain the underlying objects and join
fields as prerequisites; missing or ambiguous links remain unresolved. The observed
Analytics `LoginHistory` join key `User` maps to Data API `UserId` only when both
ends of that exact relationship are verified.

FlexiPage `flexipage:filterListCard` properties emit object prerequisites and
`ListView:<object>.<view>` references, for example `ListView:Account.MyAccounts`.
A filter without an owning object emits
`FlexiPageListView:<filterName>` and remains unresolved. Recognizing the standard
component does not prove that its configured list view exists or that its
properties are compatible with the target. List views require independent
inventory or target evidence; an object definition alone is insufficient.

Decomposed ListView inventory preserves explicit custom-field, queue, group and
role prerequisites. Custom-field API names remain direct schema references;
display-column aliases use
`ListViewColumn:<object>.<view>:<zero-based-index>:<URI-encoded-alias>:<columns-digest>`.
The digest is SHA-256 of the JSON array of all source column aliases in order.
Resolution requires an exact native view identity, unchanged Metadata API columns
before and after REST describe, equal explicit/visible column counts, and the
same source digest and alias at that position. Every resulting field path must
bind to the target schema; relationship fields and compound parents remain
prerequisites, including local definitions. Default columns, partial inventories,
permission-filtered column counts and ambiguous paths do not establish readiness.
Filters use `ListViewFilter:<object>.<view>:<zero-based-index>:<URI-encoded-alias>:<filter-digest>`.
The digest is SHA-256 of the JSON array containing scope, Boolean logic, and ordered
`[field, operation, value-or-null]` tuples. Exact view identity and a stable native
snapshot must match this source configuration. A filter binds only when its
operator and scalar value identify exactly one native predicate and no other
source filter matches that predicate; predicate order is not evidence. Resulting
paths must pass schema validation and retain local prerequisites. Boolean/code
translations, comma-separated values, unsupported escaping and ambiguous matches
remain unresolved. Older `ListViewField:<object>:<token>` references remain
unresolved until independently bound.
Unsupported sharing identities remain `ListViewSharing:<scope>:<principal>`.

Before a 2.0 candidate: freeze schemas for every automation-facing command, document
all exit codes, exercise representative 1.x consumers, run clean installation and
upgrade/rollback on each supported runtime, verify authorized disposable-org
lifecycles, and publish migration/deprecation instructions for every breaking change.
Do not change the package version or publish until those predecessor criteria pass.
