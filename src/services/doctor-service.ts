import type { DoctorCheck, DoctorProbe, DoctorResult } from '../types/doctor.js';

/** Collect every diagnostic even when one boundary is unavailable. */
export async function runDoctor(probes: readonly DoctorProbe[]): Promise<DoctorResult> {
  const checks: DoctorCheck[] = [];
  await probes.reduce(async (previous, probe) => {
    await previous;
    const status = await probe.run().catch(() => 'fail' as const);
    checks.push({ id: probe.id, status, ...(status === 'pass' ? {} : { remediation: probe.remediation }) });
  }, Promise.resolve());
  const status = checks.some((check) => check.status === 'fail')
    ? 'fail'
    : checks.some((check) => check.status === 'warn')
    ? 'warn'
    : 'pass';
  return { schemaVersion: '1.0', status, checks };
}
