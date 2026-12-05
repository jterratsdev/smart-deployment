export class DynamicQueryLookupUnavailableError extends Error {
  public constructor(objectName: string) {
    super(`The Data API schema for ${objectName} is unavailable; verify the query API context and target access.`);
    this.name = 'DynamicQueryLookupUnavailableError';
  }
}
