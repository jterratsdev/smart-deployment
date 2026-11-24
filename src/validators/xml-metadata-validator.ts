/**
 * XML Metadata Validator - US-091
 * Pre-deployment XML validation with detailed error reporting
 *
 * @ac US-091-AC-1: Validate XML syntax
 * @ac US-091-AC-2: Validate against Salesforce schema
 * @ac US-091-AC-3: Check API version compatibility
 * @ac US-091-AC-4: Validate field references
 * @ac US-091-AC-5: Report validation errors with line numbers
 * @ac US-091-AC-6: Suggest auto-fixes
 * @issue #91
 */

import { promises as fs } from 'node:fs';
import { getLogger } from '../utils/logger.js';
import { validateComponentApiVersion } from './xml/xml-api-version-rules.js';
import { generateSuggestions, validateReferences } from './xml/xml-reference-rules.js';
import { formatValidationReport } from './xml/xml-report-formatter.js';
import { parseXmlDocument } from './xml/xml-document.js';
import { detectMetadataType, validateSchema } from './xml/xml-schema-rules.js';
export type {
  ValidationError,
  ValidationResult,
  ValidationSuggestion,
  ValidationWarning,
} from './xml/xml-validation-types.js';
import type { ValidationResult } from './xml/xml-validation-types.js';

const logger = getLogger('XmlMetadataValidator');

/**
 * @ac US-091-AC-1: Validate XML syntax
 */
export class XmlMetadataValidator {
  /**
   * @ac US-091-AC-1: Validate XML syntax
   * @ac US-091-AC-5: Report validation errors with line numbers
   * Validate XML file
   */
  public async validateFile(filePath: string): Promise<ValidationResult> {
    logger.info('Validating XML file', { filePath });

    const result: ValidationResult = {
      isValid: true,
      errors: [],
      warnings: [],
      suggestions: [],
      filePath,
    };

    try {
      const content = await fs.readFile(filePath, 'utf-8');

      const document = parseXmlDocument(content, result);
      if (!document) {
        result.isValid = false;
        return result;
      }

      // These are selected local checks, not full Salesforce XSD validation.
      const metadataType = detectMetadataType(filePath);
      if (metadataType !== 'Unknown') {
        validateSchema(document, filePath, result);
        const apiVersion = document.children.find((child) => child.name === 'apiVersion')?.text;
        if (apiVersion !== undefined || metadataType === 'ApexClass' || metadataType === 'ApexTrigger') {
          const versionValidation = validateComponentApiVersion(apiVersion);
          result.errors.push(...versionValidation.errors);
          result.warnings.push(...versionValidation.warnings);
        }
        validateReferences(document, result);
      }

      // 5. Generate suggestions
      generateSuggestions(result);

      result.isValid = result.errors.filter((e) => e.severity === 'error').length === 0;

      logger.info('Validation complete', {
        filePath,
        isValid: result.isValid,
        errors: result.errors.length,
        warnings: result.warnings.length,
      });

      return result;
    } catch (error) {
      result.isValid = false;
      result.errors.push({
        type: 'syntax',
        message: error instanceof Error ? error.message : String(error),
        severity: 'error',
      });

      return result;
    }
  }

  /**
   * Format validation report
   */
  public formatReport(result: ValidationResult): string {
    return formatValidationReport(result);
  }

  /**
   * Validate multiple files
   */
  public async validateFiles(filePaths: string[]): Promise<ValidationResult[]> {
    logger.info('Validating multiple files', { count: filePaths.length });

    const results = await Promise.all(filePaths.map((path) => this.validateFile(path)));

    logger.info('Batch validation complete', {
      total: results.length,
      valid: results.filter((r) => r.isValid).length,
      invalid: results.filter((r) => !r.isValid).length,
    });

    return results;
  }
}
