import { getLogger } from '../utils/logger.js';
import { ParsingError } from '../errors/parsing-error.js';
import type { ApexTriggerMetadata, ApexTriggerEvent } from '../types/salesforce/apex.js';

import {
  extractStaticMethodCalls,
  extractInstantiations,
  extractVariableDeclarations,
} from './apex-class-dependencies.js';
import { removeComments } from './apex-class-lexical.js';

const logger = getLogger('ApexTriggerParser');

/**
 * Re-export ApexTriggerEvent from Salesforce types for backwards compatibility
 */
export type { ApexTriggerEvent as TriggerEvent } from '../types/salesforce/apex.js';

/**
 * Apex trigger dependency types
 */
export type TriggerDependencyType = 'handler' | 'variable_declaration';

/**
 * Represents a dependency found in an Apex trigger
 */
export type TriggerDependency = {
  type: TriggerDependencyType;
  className: string;
  namespace?: string;
  isManagedPackage: boolean;
};

/**
 * Result of parsing an Apex trigger
 * Optionally includes metadata from .trigger-meta.xml
 */
export type TriggerParseResult = {
  triggerName: string;
  sobjectType: string;
  events: ApexTriggerEvent[];
  handlers: TriggerDependency[];
  dependencies: TriggerDependency[];
  metadata?: ApexTriggerMetadata;
};

/**
 * Extract trigger declaration (name, object, events)
 *
 * @ac US-014-AC-1: Extract trigger object (Account, etc.)
 * @ac US-014-AC-3: Detect trigger events (before insert, etc.)
 */
function extractTriggerDeclaration(
  code: string,
  filePath: string
): { triggerName: string; sobjectType: string; events: ApexTriggerEvent[] } {
  // Pattern: trigger TriggerName on SObjectType (event1, event2, ...)
  const triggerPattern = /trigger\s+([a-zA-Z][a-zA-Z0-9_]*)\s+on\s+([a-zA-Z][a-zA-Z0-9_]*)\s*\(\s*([^)]+)\s*\)/i;
  const match = code.match(triggerPattern);

  if (!match) {
    throw new ParsingError(`Invalid trigger declaration: ${filePath}`, {
      filePath,
      suggestion: 'Trigger files must have format: trigger TriggerName on SObjectType (events)',
    });
  }

  const triggerName = match[1];
  const sobjectType = match[2];
  const eventsStr = match[3];

  // Parse events (before insert, after update, etc.)
  const eventsList = eventsStr
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e.length > 0) as ApexTriggerEvent[];

  return { triggerName, sobjectType, events: eventsList };
}

/**
 * Extract handler class references
 *
 * @ac US-014-AC-2: Extract handler class references
 * @ac US-014-AC-4: Link trigger to handler classes
 * @ac US-014-AC-5: Handle multiple handlers per trigger
 */
function extractHandlers(code: string): TriggerDependency[] {
  const handlers = new Map<string, TriggerDependency>();
  for (const dependency of [...extractStaticMethodCalls(code), ...extractInstantiations(code)]) {
    const key = `${dependency.namespace ?? ''}:${dependency.className}`;
    handlers.set(key, { ...dependency, type: 'handler' });
  }
  return [...handlers.values()];
}

/**
 * Parse an Apex trigger file and extract dependencies
 *
 * @param filePath - Path to the Apex trigger file
 * @param content - Content of the Apex trigger file
 * @returns TriggerParseResult with all extracted dependencies
 *
 * @throws {ParsingError} If the file cannot be parsed
 *
 * @example
 * ```typescript
 * const result = parseApexTrigger('AccountTrigger.trigger', triggerCode);
 * console.log(result.sobjectType); // 'Account'
 * console.log(result.events); // ['before insert', 'after update']
 * console.log(result.handlers); // [{ type: 'handler', className: 'AccountTriggerHandler', ... }]
 * ```
 */
export function parseApexTrigger(filePath: string, content: string): TriggerParseResult {
  try {
    logger.debug(`Parsing Apex trigger: ${filePath}`);

    // Validate file extension
    if (!filePath.endsWith('.trigger')) {
      throw new ParsingError(`Invalid Apex trigger file name: ${filePath}`, {
        filePath,
        suggestion: 'Apex trigger files must end with .trigger',
      });
    }

    // Remove comments
    const cleanCode = removeComments(content);

    // Extract trigger declaration
    const { triggerName, sobjectType, events } = extractTriggerDeclaration(cleanCode, filePath);
    const body = cleanCode.slice(cleanCode.indexOf('{'));

    // Extract handler class references
    const handlers = extractHandlers(body);

    // Extract variable declarations
    const varDecls: TriggerDependency[] = extractVariableDeclarations(body).map((dependency) => ({
      ...dependency,
      type: 'variable_declaration',
    }));

    // Combine all dependencies
    const dependencies = [...handlers, ...varDecls];

    const result: TriggerParseResult = {
      triggerName,
      sobjectType,
      events,
      handlers,
      dependencies,
    };

    logger.debug(`Parsed Apex trigger: ${triggerName}`, {
      sobjectType,
      events: events.length,
      handlers: handlers.length,
      dependencies: dependencies.length,
    });

    return result;
  } catch (error) {
    if (error instanceof ParsingError) {
      throw error;
    }

    throw new ParsingError(`Failed to parse Apex trigger: ${filePath}`, {
      filePath,
      originalError: error instanceof Error ? error.message : String(error),
    });
  }
}
