import { Messages } from '@salesforce/core';
import { Flags, SfCommand } from '@salesforce/sf-plugins-core';
import { createDoctorProbes } from '../services/doctor-environment.js';
import { runDoctor } from '../services/doctor-service.js';
import type { DoctorOptions, DoctorResult } from '../types/doctor.js';

Messages.importMessagesDirectoryFromMetaUrl(import.meta.url);
const messages = Messages.loadMessages('@jterrats/smart-deployment', 'doctor');

export default class Doctor extends SfCommand<DoctorResult> {
  public static readonly aliases = ['smart-deployment doctor'];
  public static readonly summary = messages.getMessage('summary');
  public static readonly description = messages.getMessage('description');
  public static readonly examples = messages.getMessages('examples');
  public static readonly flags = {
    'source-path': Flags.directory({ summary: messages.getMessage('flags.source-path.summary'), exists: true }),
    'target-org': Flags.string({ summary: messages.getMessage('flags.target-org.summary') }),
  };

  public async run(): Promise<DoctorResult> {
    const { flags } = await this.parse(Doctor);
    const result = await this.diagnose({ sourcePath: flags['source-path'], targetOrg: flags['target-org'] });
    if (!this.jsonEnabled()) {
      for (const check of result.checks) {
        this.log(`${check.status.toUpperCase()} ${messages.getMessage(`checks.${check.id}`)}`);
        if (check.remediation) this.log(`  ${check.remediation}`);
      }
    }
    if (result.status === 'fail') process.exitCode = 1;
    return result;
  }
  protected async diagnose(options: DoctorOptions): Promise<DoctorResult> {
    return runDoctor(createDoctorProbes(options));
  }
}
