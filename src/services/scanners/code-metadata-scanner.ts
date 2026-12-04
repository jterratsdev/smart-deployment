import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { parseAura } from '../../parsers/aura-parser.js';
import { parseApexClass } from '../../parsers/apex-class-parser.js';
import { parseApexTrigger } from '../../parsers/apex-trigger-parser.js';
import { buildDynamicQueryDependencyReferences } from '../../dependencies/dynamic-query-dependency-references.js';
import { parseLWC } from '../../parsers/lwc-parser.js';
import type { MetadataComponent } from '../../types/metadata.js';
import { getLogger } from '../../utils/logger.js';
import { buildApexDependencyDetails } from './apex-reference-resolver.js';
import { auraDeclarationReferences } from './aura-declaration-resolver.js';
import { bindInheritedApexTypes } from './apex-inherited-type-resolver.js';
import { localComponentReference } from './local-component-reference-resolver.js';

const logger = getLogger('CodeMetadataScanner');

export type ScannerContext = {
  fileExists: (filePath: string) => Promise<boolean>;
  shouldIgnore: (filePath: string) => boolean;
  readFile: typeof fs.readFile;
  errors: string[];
  schemaObjectNames?: ReadonlySet<string>;
};

type ApexMetadataComponent = MetadataComponent & {
  isTest?: boolean;
  testFor?: string[];
};

export type FileScanner = {
  pattern: string;
  shouldInclude?: (filePath: string) => boolean;
  parse: (filePath: string, context: ScannerContext) => Promise<MetadataComponent | undefined>;
};

export type DirectoryScanner = {
  pattern: string;
  parse: (directoryPath: string, context: ScannerContext) => Promise<MetadataComponent | undefined>;
};

export async function parseApexClassComponent(
  filePath: string,
  context: ScannerContext
): Promise<MetadataComponent | undefined> {
  try {
    const content = await context.readFile(filePath, 'utf-8');
    const parsed = parseApexClass(filePath, content);
    const boundDependencies = await bindInheritedApexTypes(filePath, parsed.dependencies, context, [
      parsed.className,
      ...parsed.innerClasses,
    ]);
    const declaredDependencyDetails = await buildApexDependencyDetails(
      filePath,
      boundDependencies,
      context.fileExists,
      context.schemaObjectNames
    );
    const dynamicQueryDependencyDetails = buildDynamicQueryDependencyReferences(parsed.dynamicQueryReferences);
    const dependencyDetails = [...declaredDependencyDetails, ...dynamicQueryDependencyDetails];

    return {
      name: parsed.className,
      type: 'ApexClass' as const,
      filePath,
      dependencies: new Set<string>(dependencyDetails.map((dependency) => dependency.nodeId)),
      dependencyDetails,
      dependents: new Set<string>(),
      priorityBoost: 0,
      isTest: parsed.testMetadata?.isTestClass ?? false,
      testFor: parsed.testMetadata?.testFor ?? [],
    } as ApexMetadataComponent;
  } catch (error) {
    const errorMsg = `Failed to parse Apex class ${filePath}: ${
      error instanceof Error ? error.message : String(error)
    }`;
    logger.warn(errorMsg);
    context.errors.push(errorMsg);
    return undefined;
  }
}

export async function parseApexTriggerComponent(
  filePath: string,
  context: ScannerContext
): Promise<MetadataComponent | undefined> {
  try {
    const content = await context.readFile(filePath, 'utf-8');
    const parsed = parseApexTrigger(filePath, content);
    const dependencyDetails = await buildApexDependencyDetails(
      filePath,
      parsed.dependencies.map((dependency) => ({
        ...dependency,
        type: dependency.type === 'handler' ? 'static_method' : 'variable_declaration',
        isStandard: false,
      })),
      context.fileExists,
      context.schemaObjectNames
    );

    return {
      name: parsed.triggerName,
      type: 'ApexTrigger' as const,
      filePath,
      dependencies: new Set(dependencyDetails.map((dependency) => dependency.nodeId)),
      dependencyDetails,
      dependents: new Set<string>(),
      priorityBoost: 0,
    };
  } catch (error) {
    const errorMsg = `Failed to parse Apex trigger ${filePath}: ${
      error instanceof Error ? error.message : String(error)
    }`;
    logger.warn(errorMsg);
    context.errors.push(errorMsg);
    return undefined;
  }
}

export async function parseLwcComponent(
  directoryPath: string,
  context: ScannerContext
): Promise<MetadataComponent | undefined> {
  const componentName = path.basename(directoryPath);
  const metaFile = path.join(directoryPath, `${componentName}.js-meta.xml`);
  const codeFile = await selectBundleSource(directoryPath, ['js', 'ts'], context);
  if (!codeFile) {
    return undefined;
  }

  try {
    const jsContent = await context.readFile(codeFile, 'utf-8');
    const metaContent =
      !context.shouldIgnore(metaFile) && (await context.fileExists(metaFile))
        ? await context.readFile(metaFile, 'utf-8')
        : undefined;
    const parsed = parseLWC(componentName, jsContent, metaContent);

    return {
      name: componentName,
      type: 'LightningComponentBundle' as const,
      filePath: codeFile,
      dependencies: new Set<string>([
        ...parsed.apexImports.map((dependency) => `ApexClass:${dependency.slice(0, dependency.lastIndexOf('.'))}`),
        ...parsed.lwcImports.map((dependency) => `LightningComponentBundle:${dependency}`),
      ]),
      dependents: new Set<string>(),
      priorityBoost: 0,
    };
  } catch (error) {
    const errorMsg = `Failed to parse LWC ${componentName}: ${error instanceof Error ? error.message : String(error)}`;
    logger.warn(errorMsg);
    context.errors.push(errorMsg);
    return undefined;
  }
}

export async function parseAuraComponent(
  directoryPath: string,
  context: ScannerContext
): Promise<MetadataComponent | undefined> {
  const componentName = path.basename(directoryPath);
  const cmpFile = await selectBundleSource(directoryPath, ['cmp', 'app', 'intf', 'evt', 'tokens'], context);
  if (!cmpFile) {
    return undefined;
  }

  try {
    const cmpContent = await context.readFile(cmpFile, 'utf-8');
    const parsed = parseAura(componentName, cmpContent);

    const dependencies = new Set<string>();
    if (parsed.apexController) {
      dependencies.add(`ApexClass:${parsed.apexController}`);
    }
    if (parsed.extendsComponent) {
      dependencies.add(auraReference(parsed.extendsComponent));
    }
    parsed.implementsInterfaces.forEach((implementedInterface) =>
      dependencies.add(auraReference(implementedInterface))
    );
    parsed.childComponents.forEach((childComponent) => dependencies.add(localComponentReference(childComponent)));
    parsed.events.forEach((event) => dependencies.add(auraReference(event)));
    parsed.declaredDependencies
      .flatMap((declaration) => auraDeclarationReferences(componentName, declaration))
      .forEach((reference) => dependencies.add(reference));

    return {
      name: componentName,
      type: 'AuraDefinitionBundle' as const,
      filePath: cmpFile,
      dependencies,
      dependencyDetails: [...dependencies].map((nodeId) => ({
        nodeId,
        kind: 'hard',
        source: 'parser',
        ...(parsed.apexController && nodeId === `ApexClass:${parsed.apexController}`
          ? { relation: 'aura-controller' as const }
          : {}),
      })),
      dependents: new Set<string>(),
      priorityBoost: 0,
    };
  } catch (error) {
    const errorMsg = `Failed to parse Aura component ${componentName}: ${
      error instanceof Error ? error.message : String(error)
    }`;
    logger.warn(errorMsg);
    context.errors.push(errorMsg);
    return undefined;
  }
}

async function selectBundleSource(
  directoryPath: string,
  extensions: readonly string[],
  context: ScannerContext
): Promise<string | undefined> {
  if (context.shouldIgnore(directoryPath)) return undefined;
  for (const extension of extensions) {
    const file = path.join(directoryPath, `${path.basename(directoryPath)}.${extension}`);
    if (await context.fileExists(file)) {
      // An ignored primary source must not promote an alternate file to inventory.
      return context.shouldIgnore(file) ? undefined : file;
    }
  }
  return undefined;
}

function auraReference(reference: string): string {
  // Preserve non-local namespaces as external references; c denotes a local bundle.
  return reference.startsWith('c:') ? `AuraDefinitionBundle:${reference.slice(2)}` : reference;
}

export const CODE_FILE_SCANNERS: FileScanner[] = [
  {
    pattern: '**/classes/**/*.cls',
    shouldInclude: (filePath) => !filePath.endsWith('.cls-meta.xml'),
    parse: parseApexClassComponent,
  },
  {
    pattern: '**/triggers/**/*.trigger',
    shouldInclude: (filePath) => !filePath.endsWith('.trigger-meta.xml'),
    parse: parseApexTriggerComponent,
  },
];

export const CODE_DIRECTORY_SCANNERS: DirectoryScanner[] = [
  {
    pattern: '**/lwc/*',
    parse: parseLwcComponent,
  },
  {
    pattern: '**/aura/*',
    parse: parseAuraComponent,
  },
];
