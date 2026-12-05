import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { DynamicQueryTargetLookup } from './dynamic-query-target-validator.js';
import { DynamicQueryLookupUnavailableError } from './dynamic-query-lookup-error.js';

const execFileAsync = promisify(execFile);

type QueryExecutor = (file: string, args: string[]) => Promise<{ stdout: string }>;

type SfDescribeJson = {
  status?: number;
  name?: string;
  result?: {
    fields?: Array<{ name?: string }>;
  };
};

function isUnavailableDescribe(error: unknown): boolean {
  if (!(error instanceof Error) || !('stdout' in error) || typeof error.stdout !== 'string') return false;
  try {
    const response = JSON.parse(error.stdout) as SfDescribeJson | null;
    return response?.status === 1 && response.name === 'NOT_FOUND';
  } catch {
    return false;
  }
}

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
    ]).catch((error: unknown) => {
      if (isUnavailableDescribe(error)) throw new DynamicQueryLookupUnavailableError(objectName);
      throw error;
    });
    const parsed = JSON.parse(stdout) as SfDescribeJson;
    if (parsed.status === 1 && parsed.name === 'NOT_FOUND') throw new DynamicQueryLookupUnavailableError(objectName);
    const fields = parsed.result?.fields;
    if (parsed.status !== 0 || !Array.isArray(fields) || fields.some((field) => typeof field?.name !== 'string')) {
      throw new Error('Unable to verify dynamic SOQL fields: invalid object describe response.');
    }

    return fields.some((field) => field.name!.toLowerCase() === fieldName.toLowerCase());
  }
}
