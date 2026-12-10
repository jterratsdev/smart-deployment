import { SmartDeploymentError } from './base-error.js';

export class ApiRequestLimitError extends SmartDeploymentError {
  public constructor() {
    super(
      'Salesforce API request limit reached (REQUEST_LIMIT_EXCEEDED). Retry when API capacity is available.',
      'REQUEST_LIMIT_EXCEEDED'
    );
  }
}

/** Preserve the actionable API code without forwarding transport details or credentials. */
export function throwIfApiRequestLimit(error: unknown): void {
  if (error === null || typeof error !== 'object') return;
  if (['errorCode', 'code', 'name'].some((key) => Reflect.get(error, key) === 'REQUEST_LIMIT_EXCEEDED'))
    throw new ApiRequestLimitError();
}
