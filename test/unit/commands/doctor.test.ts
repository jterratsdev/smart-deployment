import { expect } from 'chai';
import { afterEach, describe, it } from 'mocha';
import Doctor from '../../../src/commands/doctor.js';
import type { DoctorResult } from '../../../src/types/doctor.js';

class DiagnosticCommand extends Doctor {
  public result: DoctorResult = { schemaVersion: '1.0', status: 'pass', checks: [] };
  protected diagnose(): Promise<DoctorResult> {
    return Promise.resolve(this.result);
  }
}

describe('doctor command contract', () => {
  const previousExitCode = process.exitCode;
  afterEach(() => {
    process.exitCode = previousExitCode;
  });

  async function run(result: DoctorResult, json: boolean) {
    const command = new DiagnosticCommand([], {} as never);
    command.result = result;
    const output: string[] = [];
    const io = command as unknown as {
      parse: () => Promise<unknown>;
      jsonEnabled: () => boolean;
      log: (value: string) => void;
    };
    io.parse = async () => ({ flags: {} });
    io.jsonEnabled = () => json;
    io.log = (value) => output.push(value);
    return { result: await command.run(), output };
  }

  it('returns schema versioned failures in JSON without human output', async () => {
    const report: DoctorResult = {
      schemaVersion: '1.0',
      status: 'fail',
      checks: [{ id: 'node', status: 'fail', remediation: 'Upgrade Node.' }],
    };
    expect(await run(report, true)).to.deep.equal({ result: report, output: [] });
    expect(process.exitCode).to.equal(1);
  });

  it('prints warnings with remediation without setting a failing exit code', async () => {
    process.exitCode = 0;
    const report: DoctorResult = {
      schemaVersion: '1.0',
      status: 'warn',
      checks: [{ id: 'target', status: 'warn', remediation: 'Select a target.' }],
    };
    const response = await run(report, false);
    expect(response.result).to.deep.equal(report);
    expect(response.output.join(' ')).to.include('WARN Target org access').and.include('Select a target.');
    expect(process.exitCode).to.equal(0);
  });
});
