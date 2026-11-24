import { RECOMMENDED_API_VERSION } from '../../constants/api-version.js';
import type { ValidationResult } from './xml-validation-types.js';

/** Component version settings pin behavior; endpoint retirement is a separate policy. */
export function validateComponentApiVersion(
  apiVersion: string | undefined
): Pick<ValidationResult, 'errors' | 'warnings'> {
  if (apiVersion === undefined) {
    return {
      errors: [],
      warnings: [
        {
          message: 'No API version specified',
          suggestion: 'Review and explicitly declare the intended component API version.',
        },
      ],
    };
  }

  const version = Number(apiVersion);
  if (!/^[1-9]\d*(?:\.0)?$/.test(apiVersion) || !Number.isSafeInteger(version)) {
    return {
      errors: [
        {
          type: 'version',
          message: `Invalid component API version: "${apiVersion}". Expected a positive release number such as 39.0.`,
          severity: 'error',
        },
      ],
      warnings: [],
    };
  }

  if (version > RECOMMENDED_API_VERSION) {
    return {
      errors: [],
      warnings: [
        {
          message: `API version ${version} is newer than tested version ${RECOMMENDED_API_VERSION}`,
          suggestion:
            'Verify target-org support and component behavior; the plugin does not change the declared version.',
        },
      ],
    };
  }
  if (version < RECOMMENDED_API_VERSION - 5) {
    return {
      errors: [],
      warnings: [
        {
          message: `Component API version ${version} is older than tested version ${RECOMMENDED_API_VERSION}; age alone does not block validation.`,
          suggestion:
            'Review versioned behavior and regression-test any manual upgrade. Endpoint retirement does not by itself invalidate this component version.',
        },
      ],
    };
  }
  return { errors: [], warnings: [] };
}
