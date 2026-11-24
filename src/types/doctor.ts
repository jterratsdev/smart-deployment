export type DoctorStatus = 'pass' | 'warn' | 'fail';
export type DoctorCheckId = 'node' | 'sf' | 'project' | 'config' | 'api' | 'git' | 'reports' | 'target';
export type DoctorCheck = { id: DoctorCheckId; status: DoctorStatus; remediation?: string };
export type DoctorResult = { schemaVersion: '1.0'; status: DoctorStatus; checks: DoctorCheck[] };
export type DoctorOptions = { sourcePath?: string; targetOrg?: string };
export type DoctorProbe = { id: DoctorCheckId; run: () => Promise<DoctorStatus>; remediation: string };
