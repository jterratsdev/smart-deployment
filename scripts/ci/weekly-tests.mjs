import { appendFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export async function shouldSkipWeeklyTests({ repository, branch, runNumber, sha, token }, fetchImpl = fetch) {
  const url = new URL(`https://api.github.com/repos/${repository}/actions/workflows/test.yml/runs`);
  url.searchParams.set('event', 'schedule');
  url.searchParams.set('branch', branch);
  try {
    const response = await fetchImpl(url, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error(`GitHub returned HTTP ${response.status}`);
    const { workflow_runs: runs } = await response.json();
    const previous = runs.filter((run) => run.run_number < runNumber).sort((a, b) => b.run_number - a.run_number)[0];
    return Boolean(sha && previous?.head_sha === sha);
  } catch {
    console.warn('Could not read scheduled run history. Running the full test suite.');
    return false;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const skip = await shouldSkipWeeklyTests({
    repository: process.env.GITHUB_REPOSITORY,
    branch: process.env.GITHUB_REF_NAME,
    runNumber: Number(process.env.GITHUB_RUN_NUMBER),
    sha: process.env.GITHUB_SHA,
    token: process.env.GITHUB_TOKEN,
  });
  if (skip) console.log('Skipping weekly tests because the previous scheduled run used the same commit.');
  await appendFile(process.env.GITHUB_OUTPUT, `skip_weekly=${skip}\n`);
}
