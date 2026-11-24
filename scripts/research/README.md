# Deployment research probes

These scripts perform real Salesforce operations. Run remote stages only with
explicit authorization for the target org. Initialization is local; no stage runs
automatically after another.

Set `SF_TARGET_ORG` and a **nonexistent directory directly under the system
temporary directory** in `SD_GRAPH_PROBE_DIR` or `SD_MIXED_AURA_PROBE_DIR`.
Initialize with `metadata-graph-probe.py init` or
`mixed-aura-cycle-probe.py cold-init`. Keep the generated ownership marker and
reuse that directory for subsequent stages. Fixture names include a random run
identifier. Existing directories and symbolic links are rejected. Resume requires the original
canonical temporary root; copying its marker to another directory is rejected.

Before the first mutation, the guard pins the org ID and checks every fixture
identity for absence using complete query results. Each remote command verifies
the org ID again. Cleanup requires an attempted deployment from the same run and
accepts only that run's fixture identities. The cleanup directory must contain
exactly the two generated regular manifests. Deploy and retrieve validate the
generated package configuration and source tree before invoking Salesforce CLI. Do not edit the ownership marker or
reuse generated fixtures for other work.

The mixed probe's separate `real-retrieve` / `real-deploy` mode requires a new
temporary directory, `SD_ALLOW_REAL_REDEPLOY=1`, and `SD_REAL_METADATA` as a JSON
array of explicit `Type:Name` identities for retrieval. Wildcards are rejected.
The redeployment checks the retrieved source hashes and pinned org identity;
this mode has no destructive cleanup stage. Unchanged source can still trigger
Salesforce deployment effects and requires explicit authorization.

Local guard tests run without an org:

```sh
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s test/research -p 'test_*.py' -v
```

The safeguards are covered with mocked Salesforce CLI responses. Live platform
behavior, API compatibility, and permissions still require an authorized org
validation. The run directory must remain under the operator's control; these
checks do not provide transactional isolation against concurrent local edits or
remote metadata changes.
