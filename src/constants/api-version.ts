/**
 * Tested API baseline and legacy opt-in version policy.
 *
 * Component version settings preserve versioned behavior. Endpoint support is
 * separate and must be established for the actual API and target org.
 *
 * @see https://developer.salesforce.com/docs/atlas.en-us.api.meta/api/
 */

/**
 * Legacy helper threshold retained for compatibility, not a Salesforce retirement
 * floor. It is not applied to component XML or enforced on deployment connections.
 *
 * @deprecated Do not use this value to establish component or endpoint support.
 */
export const MIN_API_VERSION = 40.0;

/**
 * Plugin-tested API baseline, not a claim about the latest Salesforce release.
 *
 * Current tested version: Summer '26 = 67.0
 *
 * @constant
 */
export const RECOMMENDED_API_VERSION = 67.0;

/**
 * Historical endpoint versions retired in Summer '25. Retained under the legacy
 * export name for compatibility. This retirement does not invalidate API version
 * settings on Apex classes, triggers, Visualforce pages, flows or process builders.
 *
 * Source: https://help.salesforce.com/s/articleView?id=000389618&type=1
 */
export const DEPRECATED_API_VERSIONS = [21.0, 22.0, 23.0, 24.0, 25.0, 26.0, 27.0, 28.0, 29.0, 30.0] as const;

/**
 * Legacy opt-in governance helper; not used by runtime validation or deployment.
 * Its results do not establish Salesforce component or endpoint compatibility.
 *
 * @deprecated Retained for callers of the former minimum-version policy.
 *
 * @param version - API version to validate (e.g., "59.0" or 59.0)
 * @returns Object with validation result and message
 *
 * @example
 * ```typescript
 * const result = validateApiVersion('40.0');
 * if (!result.valid) {
 *   console.error(result.message);
 * }
 * ```
 */
export function validateApiVersion(version: string | number): {
  valid: boolean;
  level: 'error' | 'warning' | 'ok';
  message: string;
} {
  const numVersion = typeof version === 'string' ? parseFloat(version) : version;

  if (isNaN(numVersion)) {
    return {
      valid: false,
      level: 'error',
      message: `Invalid API version format: "${version}". Expected format: "59.0" or 59.0`,
    };
  }

  // Check if version is below minimum
  if (numVersion < MIN_API_VERSION) {
    return {
      valid: false,
      level: 'error',
      message:
        `API version ${numVersion} is below the minimum supported version ${MIN_API_VERSION} of this legacy opt-in policy. ` +
        `Review sfdx-project.json against tested baseline ${RECOMMENDED_API_VERSION} before any update. ` +
        'This result does not determine whether Salesforce supports a component or request endpoint.',
    };
  }

  // Check if version is deprecated
  if (DEPRECATED_API_VERSIONS.includes(numVersion as never)) {
    return {
      valid: true,
      level: 'warning',
      message:
        `API endpoint version ${numVersion} was retired in Summer '25. ` +
        'Component version settings are a separate concern.',
    };
  }

  // Check if version is outdated (more than 4 releases old)
  const versionsBehind = RECOMMENDED_API_VERSION - numVersion;
  if (versionsBehind >= 4) {
    return {
      valid: true,
      level: 'warning',
      message:
        `API version ${numVersion} is ${Math.floor(
          versionsBehind
        )} versions behind the tested baseline (${RECOMMENDED_API_VERSION}). ` +
        'Review versioned behavior and test before any upgrade.',
    };
  }

  return {
    valid: true,
    level: 'ok',
    message: `API version ${numVersion} passes the legacy opt-in policy; target support is not established.`,
  };
}

/**
 * Describe the legacy opt-in helper without implying runtime enforcement.
 *
 * @deprecated Retained for compatibility with the former minimum-version policy.
 *
 * @returns Information string about version requirements
 */
export function getApiVersionRequirements(): string {
  return (
    `Legacy opt-in policy threshold: ${MIN_API_VERSION}.\n` +
    `Plugin-tested baseline: ${RECOMMENDED_API_VERSION}.\n` +
    '\n' +
    'This helper is not runtime connection or component validation.\n' +
    'Endpoint versions 21.0-30.0 were retired in Summer 2025; component version settings are separate.\n' +
    '\n' +
    'Review sfdx-project.json before changing its sourceApiVersion; regression-test component version changes:\n' +
    `"sourceApiVersion": "${RECOMMENDED_API_VERSION}"`
  );
}
