# Deployment environment diagnostics

Run `sf smart-deployment doctor --source-path . --json` before planning a release.
The command reads configuration and checks permissions; it does not create reports,
change repository configuration, deploy metadata, publish agents, or activate versions.

The result contains `schemaVersion: "1.0"`, an overall `status`, and ordered `checks`
with stable `id` and `status` fields. Failed or warning checks include `remediation`.
Statuses are `pass`, `warn`, or `fail`. A failure sets exit code 1; warnings and passes
use exit code 0. `--json` returns the standard Salesforce CLI JSON envelope without
additional human progress output. Diagnostic errors never include raw provider
exceptions, credentials, local paths, usernames, or org IDs.

Checks cover Node 20+, Salesforce CLI availability, Salesforce project package
directories, deployment configuration, configured API version consistency and
catalog evidence, Git/project root alignment, and report destination permissions.
Report access is checked without a test write; filesystem permissions can still
change before a real deployment writes its report.

Target access is opt-in: `--target-org my-alias` verifies the authenticated org
identity. Without that flag, target access is a warning; local checks still run.
A missing Git repository is a failure; a Salesforce project nested inside a Git
repository is a warning requiring the operator to confirm the intended checkout.
No network or org access is needed for the local checks.

This initial diagnostic surface does not verify plugin/provider command versions,
canonical remote identity, external metadata dependencies, or lifecycle readiness.
Use analysis and the relevant provider validation to assess those separately.
