import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { DynamicQueryTargetLookup } from './dynamic-query-target-validator.js';

const execFileAsync = promisify(execFile);

type QueryExecutor = (file: string, args: string[]) => Promise<{ stdout: string }>;

type SfDescribeJson = {
  status?: number;
  result?: {
    fields?: Array<{ name?: string }>;
  };
};

export class SfCliMetadataLookup implements DynamicQueryTargetLookup {
  public constructor(private readonly execute: QueryExecutor = execFileAsync) {}

  public async hasCustomField(targetOrg: string, objectName: string, fieldName: string): Promise<boolean> {
    // FieldDefinition can omit compound constituents such as Contact.FirstName.
    const { stdout } = await this.execute('sf', [
      'sobject',
      'describe',
      '--sobject',
      objectName,
      '--target-org',
      targetOrg,
      '--json',
    ]);
    const parsed = JSON.parse(stdout) as SfDescribeJson;
    const fields = parsed.result?.fields;
    if (parsed.status !== 0 || !Array.isArray(fields) || fields.some((field) => typeof field?.name !== 'string')) {
      throw new Error('Unable to verify dynamic SOQL fields: invalid object describe response.');
    }

    return fields.some((field) => field.name!.toLowerCase() === fieldName.toLowerCase());
  }
}
