# Resuming Agentforce publication

`ci-publish` records durable command receipts when an execution includes Agentforce
publication. Dry-run remains the default. Executing requires an explicit target org;
activation still requires `--auto-activate`.

```bash
sf smart-deployment ci-publish --since <commit-sha> --target-org release --no-dry-run --auto-activate
sf smart-deployment ci-publish --since <commit-sha> --target-org release --no-dry-run --auto-activate --resume
```

Use the same source, commit baseline, API version and activation options on resume.
The CLI resolves the target's authenticated org identity, pins execution to its
username and verifies the identity before each new command. A different alias for
the same org can resume; an alias now pointing to another org cannot.

The default journal is `.smart-deployment/ci-publish/lifecycle.jsonl` in the project.
`--state-file .smart-deployment/ci-publish/release-42.jsonl` selects a separate journal
for a distinct deployment. Relative paths are resolved against the Salesforce
project root. Absolute paths must use the canonical project path. Journals must be
inside the project and outside its package source directories. Existing journals
are never overwritten by a fresh execution. `--resume` and `--state-file` require
`--no-dry-run`; dry-run does not access lifecycle state.

Persistent execution currently accepts Salesforce CLI commands only. A plan containing
a non-skipped `vlocity` command is rejected before any command runs. Source packages
must be subdirectories of the project; package directory `.` is unsupported because
the journal must remain outside deployed source.

The version 1.0 JSONL journal binds receipts to the canonical project, org ID and a
SHA-256 fingerprint of the plan, package source files, project configuration,
`.forceignore` and `.smart-deployment.json`. It stores command keys, statuses and
published versions, without raw command output or credentials. Keep journals local:
their context contains an org ID and a project path. Completed commands are restored
in plan order without executing them again. A stored publication version supplies
the later activation command. Changing source or plan options rejects resume before
any deployment command runs, including adding activation to a previously
publish-only plan.

The JSON result adds `lifecycle.resumedCommands` and `lifecycle.publishedVersions`.
Human output identifies recovered commands. Release report evidence marks recovered
operations with an operation ID ending in `:recovered` and does not invent a new
subprocess exit code for them.

## Failures and interrupted processes

The executor synchronously persists and flushes a `started` receipt before launching
each command, then flushes its confirmed result. A confirmed publication must include
a valid version number, even when activation is disabled. A positive numeric failure
from activation can be retried with the same recorded version and explicit activation
option. Other failed remote mutations are not automatically replayed.

A network interruption, killed process, publish failure, unparseable publication
version, or failure to save the result can leave an uncertain outcome. Resume stops
in that case. Salesforce may already have completed the operation; an absent receipt
does not prove that it is safe to repeat it. Inspect the remote operation and version
history before taking any further action. This release does not provide automatic
remote reconciliation or an editing command for uncertain receipts. Do not delete
the journal or choose another journal to bypass an uncertain publication.

An exclusive adjacent `.lock` prevents concurrent use of the same journal. Normal
completion or handled failure releases it. After a process crash, the lock can remain;
verify that the original process has stopped before manually removing only that stale
lock. Removing a lock does not resolve uncertain receipts. Corrupt, truncated,
incompatible or out-of-order journals are rejected. No stale lock is stolen
automatically, and symlinked state/source paths are rejected.

This mechanism prevents replay of confirmed commands within the same journal. It
does not provide an exactly-once transaction with Salesforce, protect against an
operator starting a second journal, or make source files and remote credentials
immutable against concurrent modification. Avoid editing the source or authentication
while deployment runs. File writes use fsync; directory fsync is unavailable on
Windows. Live-org lifecycle validation and automatic reconciliation remain pending.

Deterministic coverage lives in `test/unit/deployment/lifecycle-execution.test.ts`,
the `lifecycle-state*` and `lifecycle-plan-fingerprint` tests, command tests and
`test/unit/reports/lifecycle-report-facts.test.ts`. These use temporary projects and
mocked org/provider calls, so normal CI needs no authenticated org.
