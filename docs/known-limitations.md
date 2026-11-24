# Known Limitations

This document tracks important current limitations of the Smart Deployment plugin.

## Deployment Execution

- The command layer is usable, but live deployment coverage against real orgs is still narrower than the local test coverage.
- `status` and `resume` are driven by persisted local state and are not yet a full remote deployment polling system.

## `ci-publish` Coordinated Execution Is All-Or-Nothing

`sf smart-deployment ci-publish --no-dry-run` runs `SpecialDeploymentPlanExecutor.execute()`
against the whole plan built by `SpecialDeploymentPlanService`. Since the AC-004 deploy guard
(`src/deployment/data-quality-rule-guard.ts`) was closed on this path, the executor refuses to
run **any** command whenever the plan already has `success: false` or a non-empty `errors`
array (`src/deployment/special-deployment-executor.ts`) — not just the phase that produced the
error.

**Behavior change:** before that fix, a phase error (for example an OmniStudio `blocked`
classification, or an AI-evaluation `subjectName` precheck failure) was reported, but the core
metadata phase and other unaffected phases still ran. Now, any provider's phase error stops the
entire coordinated run, including core metadata that has nothing to do with the error. This is
intentionally more fail-closed and consistent with AC-004 (MatchingRules/DuplicateRule must
never deploy without org evidence), but a CI pipeline that relied on getting a partial core
deploy alongside a known, tolerated OmniStudio or AI-evaluation issue will now get no deploy at
all until that issue is resolved.

The command reports this case distinctly ("Coordinated publish was blocked before any command
ran", listing every plan error) rather than claiming a phase ran and failed, since no command
was actually attempted (see `reportBlockedBeforeExecution` in `src/commands/ci-publish.ts`).

**To unblock a run:** either fix the blocking condition (resolve the `local-missing`/inactive
matching-rule reference, add the missing AI-evaluation subject, or correct the OmniStudio
path/VBT shape), or exclude the blocked path from this `ci-publish` run (e.g. via
`.forceignore`, a narrower `--source-path`, or a different `--since` revision) so the plan no
longer contains the error. There is currently no flag to downgrade a specific phase's error to
a warning and still run the rest of the plan.

## Circular Dependency Remediation

Reference cycles can be packaged atomically only when an explicit co-deployment policy admits them. This is separate
from legacy source-edit remediation, which remains conservative and is unavailable for scoped deployments.
Unsupported or ambiguous cycles remain blocking.

The generic Aura record-page policy recognizes a parser-proven `View` override → FlexiPage component → Aura
controller → Apex schema reference back to the same object (or an owned field). It uses structured relation facts,
not component names or explanatory text. Missing, AI/manual or conflicting evidence does not authorize the pattern.
Explicit ordering/activation constraints and unrelated internal cycles remain blocking; external prerequisites stay
visible. The unit cannot be split to satisfy a wave limit, and forward compatibility does not authorize deletion.

This policy does not generally allow Aura inheritance cycles, arbitrary mixed metadata cycles or Apex inheritance
cycles. The original reference graph remains available; only the scheduling graph groups admitted components.

See [Circular dependency remediation spec](CIRCULAR_DEPENDENCY_REMEDIATION_SPEC.md) for the intended direction.

## Dependency Identity and Platform References

FlexiPage component names are resolved against the complete scanned Aura/LWC inventory, including other package
directories. Missing or ambiguous local definitions remain `LightningComponent:<reference>` dependencies; component
name casing is not evidence of type. Ignored primary bundle sources are excluded from that inventory. Parser callers
should consume `componentReferences`; the legacy `lwcComponents`/`auraComponents` arrays are deprecated and empty.

`Record.Field` uses the page's `sobjectType`. Missing context and relationship paths that require schema resolution
remain explicit unresolved references. Namespaced UI references are retained and only exact, documented platform
contracts are satisfied automatically. A recognized panel identity does not validate its properties, actions or fields;
unknown namespaces and optional-feature components are not assumed available.

Apex symbol extraction remains a bounded lexical analysis, not a full Apex compiler. Local variable bindings,
inline queries, nested interfaces and documented platform symbols are distinguished from deployable class names.
Recognizing a standard sObject identity does not prove its availability: it still needs local source or target evidence.

## AI Support

- AI support is optional and can fall back to heuristics
- not every product path is equally AI-enriched yet
- provider support is still early-stage despite the shared abstraction

## XML Validation

The validator checks XML syntax with a parser and performs selected source-format checks for ApexClass,
ApexTrigger, CustomObject, CustomField, RecordType, WebLink, Profile, and PermissionSet. It distinguishes
decomposed object children, accepts prefixed roots, and does not interpret comments or CDATA as metadata tags.
Other types receive syntax validation only. These checks are not complete Salesforce XSD or target-org validation,
and automatic fix-up is not implemented.

Component `<apiVersion>` is independent of the project's `sourceApiVersion`, the package `<version>`, and the API
endpoint used by the CLI. Older component versions, including versions below 40, produce advisory warnings rather
than local deployment blockers. Updating component versions requires behavior review and testing; the plugin does
not rewrite them or suggest an automatic upgrade/downgrade. An explicitly specified malformed version remains an
error; versions newer than the tested baseline receive an advisory warning.

Salesforce's [API retirement notice](https://help.salesforce.com/s/articleView?id=000389618&type=1) explicitly excludes
the API versions of Apex classes, triggers, Visualforce pages, Flows, and Process Builders from the retirement of
SOAP/REST/Bulk endpoints 21–30. [Apex version settings](https://developer.salesforce.com/docs/platform/apex-dev/references/apex-dev/apex-classes-version-settings-intro.html)
preserve version-specific behavior. This does not guarantee that any particular component can deploy to the target.
The target-reference resolver's own API coverage limits remain separate, and this change does not configure the
CLI connection version. The exported legacy `validateApiVersion()` helper retains its minimum-40 behavior for
compatibility, but is not used to validate source components or enforce CLI transport versions.

## OmniStudio Channel Classification

`OmniStudioVlocityProvider` classifies OmniStudio candidate paths into `native-metadata`,
`managed-datapack`, or `blocked` (see `src/deployment/omnistudio-channel-classifier.ts` and
`docs/architecture/c4-omnistudio-channel-classification.md`). It never generates an executable
VBT job, imports a DataPack, or deploys native OmniStudio metadata — classification only. A
`blocked` path fails the plan (`plan.success = false`). Reason → remedy:

Each `blocked` classification carries a `remedy` string (see `BLOCKED_REMEDIES` in
`omnistudio-channel-classifier.ts`) that is appended to the provider's plan error. Keep this
table and that map in sync.

| Reason              | What it means                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Remedy                                                                                                                                                                                                                                                                                                                                   |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `unknown-shape`     | Path matches neither the native Metadata API registry (`omniDataTransforms/*.rpt-meta.xml`, `omniIntegrationProcedures/*.oip-meta.xml`, `omniScripts/*.os-meta.xml`, `omniUiCard/*.ouc-meta.xml`) nor the VBT `<DataPackType>/<Name>/<Name>_DataPack.json` layout, or a native-looking directory has the wrong suffix. Also covers a DataPack JSON read that resolves outside the project root (`..` traversal, or a symlink that escapes the root)                                                                                                                                                                                                                                                              | Keep only native registry files (`omniDataTransforms/*.rpt-meta.xml`, `omniIntegrationProcedures/*.oip-meta.xml`, `omniScripts/*.os-meta.xml`, `omniUiCard/*.ouc-meta.xml`) or VBT exports shaped as `<Type>/<Name>/<Name>_DataPack.json`; if the path is not OmniStudio, add it to `.forceignore`                                       |
| `identity-unproven` | A VBT DataPack shape was found, but `VlocityRecordSObjectType` is not a strict `<ns>__<Name>__<suffix>` managed API name (an unmanaged `Object__c`/`Field__c` value never counts, even if another field in the record looks namespaced), and the `%vlocity_namespace%` token is unresolved because no root-level `namespace:` key is declared in `vlocity.yaml` (a nested/indented key is ignored). Also covers malformed DataPack JSON, a DataPack JSON file over its size cap, and a `vlocity.yaml` file over its (smaller) size cap — both checked via `stat` before the file is read, and an unresolvable real path (symlink check failure on either the project root or the file) fails closed the same way | For an unresolved `%vlocity_namespace%` token, declare a root-level `namespace: <ns>` in `vlocity.yaml` at the project root; otherwise re-export with VBT so `VlocityRecordSObjectType` carries a concrete `<ns>__<Name>__<suffix>` managed API name (fix or re-export if the DataPack JSON or `vlocity.yaml` is malformed or oversized) |
| `channel-conflict`  | The same logical artifact was classified as both native and managed in the same input. The managed side's VBT `VlocityDataPackType` is mapped to its native counterpart first (`DataRaptor`→`OmniDataTransform`, `IntegrationProcedure`→`OmniIntegrationProcedure`, `OmniScript`→`OmniScript`, `FlexCard`→`OmniUiCard`), then both sides' `<Name>` are case-folded before comparing (Salesforce DeveloperName/component-name uniqueness is case-insensitive); a DataPack type with no native counterpart (e.g. `SObject`) never conflicts                                                                                                                                                                        | Keep the artifact in exactly one format (native Metadata API or managed DataPack) and remove the other                                                                                                                                                                                                                                   |

Managed DataPack import itself (`vlocity packDeploy`) is out of scope for this classifier and is
deferred to a separately scoped lifecycle task with target-org evidence.

**Open assumption on `channel-conflict` naming (F2):** the VBT-to-native type mapping above is
confirmed on the native side (Metadata API registry), but the assumption that a VBT DataPack
folder name for `IntegrationProcedure`/`OmniScript` lines up exactly with the native file name
(e.g. both use a `Type_SubType_Language`-style name) is not independently verified against VBT
documentation or a real exported DataPack — this is architecture doc TBD #2. The classifier
compares the `<Name>` segment exactly (case-sensitive) after type mapping, which fails closed
(flags a conflict whenever the names match) but will not catch a real VBT naming convention that
differs from the native file name for the same artifact.

## Reporting And Contracts

- command output is becoming more structured, but the JSON contract should still be treated as evolving
- analysis reports are real and written to disk, but broader deployment-reporting semantics are still being hardened

## Historical Docs

Several documents were archived because they described non-existent flags or superseded workflows. If you find references to `--ai-auto`, `--use-plan`, `--strict`, `--verify-against-plan`, or `--max-diff`, treat those as historical material, not current product behavior.

## Role and Validation Rule Discovery

Role source files retain explicit `parentRole` dependencies. Decomposed validation rules retain their owning object, direct custom-field references and `$Permission` references from their formula. String literals are excluded from reference extraction. Relationship formulas and the complete formula language still require schema-aware or target-org validation; this bounded parser is not a Salesforce formula compiler.

An acyclic object-to-FlexiPage override follows prerequisite ordering, with the page before the object. Only a cycle can enter the existing compatible co-deployment policy; the original graph remains intact.
