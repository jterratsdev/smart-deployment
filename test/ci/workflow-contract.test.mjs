import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { shouldSkipWeeklyTests } from '../../scripts/ci/weekly-tests.mjs';

const workflow = (name) => new URL(`../../.github/workflows/${name}`, import.meta.url);

const current = { repository: 'owner/repo', branch: 'main', runNumber: 42, sha: 'abc' };

test('weekly comparison uses the last earlier scheduled run even if it failed', async () => {
  const fetchImpl = async (url) => {
    assert.equal(url.pathname, '/repos/owner/repo/actions/workflows/test.yml/runs');
    assert.equal(url.searchParams.get('branch'), 'main');
    assert.equal(url.searchParams.get('event'), 'schedule');
    return Response.json({
      workflow_runs: [
        { run_number: 42, head_sha: 'current' },
        { run_number: 20, head_sha: 'old' },
        { run_number: 41, head_sha: 'abc', conclusion: 'failure' },
      ],
    });
  };
  assert.equal(await shouldSkipWeeklyTests(current, fetchImpl), true);
  assert.equal(await shouldSkipWeeklyTests({ ...current, sha: 'new' }, fetchImpl), false);
});

test('weekly tests run without usable history', async () => {
  for (const fetchImpl of [
    async () => Response.json({ workflow_runs: [] }),
    async () => Response.json({ workflow_runs: [{ run_number: 42, head_sha: 'abc' }] }),
    async () => new Response(null, { status: 403 }),
    async () => {
      throw new Error('offline');
    },
  ]) {
    assert.equal(await shouldSkipWeeklyTests(current, fetchImpl), false);
  }
});

test('only scheduled runs compare commits and skipped lockfile checks gate the full test matrix', async () => {
  const source = await readFile(workflow('test.yml'), 'utf8');
  assert.match(source, /if: github.event_name == 'schedule'\n +env:[\s\S]*?run: node scripts\/ci\/weekly-tests.mjs/);
  assert.match(
    source,
    /yarn-lockfile-check:\n    needs: required-check-contexts\n    if: needs.required-check-contexts.outputs.skip_weekly != 'true'/
  );
  assert.match(source, /linux-unit-tests:[\s\S]*?needs:\n      - required-check-contexts\n      - yarn-lockfile-check/);
});

test('Tests workflow runs on pull requests and emits the exact nuts context', async () => {
  const source = await readFile(workflow('test.yml'), 'utf8');

  assert.match(source, /^on:\n  pull_request:\n    branches:\n      - main$/m);
  assert.match(source, /^  linux-nuts:\n    name: nuts$/m);
});

test('clean install pipes plugin inspection JSON to Node to avoid OS argument limits', async () => {
  const script = await readFile(new URL('../../scripts/ci/clean-install-test.sh', import.meta.url), 'utf8');
  assert.match(script, /plugins inspect "\$PACKAGE_NAME" --json\s*\|\s*node /);
  assert.match(script, /readFileSync\(0, "utf8"\)/);
});

test('Sonar Analyze always dispatches on a GitHub-hosted runner', async () => {
  const source = await readFile(workflow('sonarqube.yml'), 'utf8');
  const analyzeJob = source.match(/  scan:\n    name: Analyze\n    runs-on: (.+)/);

  assert.equal(analyzeJob?.[1], 'ubuntu-latest');
  assert.match(source, /::warning::Cloudflare Access proxy could not validate SonarQube access/);
  assert.match(source, /echo "SONAR_RUN_ENABLED=false" >> "\$GITHUB_ENV"/);
  assert.doesNotMatch(source, /if \[\[ "\$GITHUB_EVENT_NAME" == "pull_request" \]\]/);
});
