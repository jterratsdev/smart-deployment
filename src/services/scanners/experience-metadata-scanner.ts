import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { parseEmailTemplate } from '../../parsers/email-template-parser.js';
import { parseFlexiPage } from '../../parsers/flexipage-parser.js';
import { parseLayout } from '../../parsers/layout-parser.js';
import { parseVisualforce } from '../../parsers/visualforce-parser.js';
import type { MetadataComponent } from '../../types/metadata.js';
import { classicRegistrationMergeReferences, classicUserMergeReferences } from './email-merge-reference-resolver.js';
import { localComponentReference } from './local-component-reference-resolver.js';
import {
  layoutButtonReference,
  layoutFieldReference,
  layoutOwnerReference,
  layoutRelatedListReference,
  layoutWebLinkReference,
} from './layout-reference-resolver.js';

function addAll(target: Set<string>, values: Iterable<string>, defaultType?: string): void {
  for (const value of values) {
    target.add(defaultType && !value.includes(':') ? `${defaultType}:${value}` : value);
  }
}

export async function parseLayoutComponent(filePath: string): Promise<MetadataComponent | undefined> {
  const layoutName = path.basename(filePath, '.layout-meta.xml');
  const parsed = await parseLayout(filePath, layoutName);
  const owner = layoutOwnerReference(parsed.object);
  const buttons = parsed.buttonReferences.map((reference) => layoutButtonReference(owner, reference));

  const deps = new Set<string>();
  const optionalDependencies = new Set<string>();
  // Global is the publisher layout context, not a deployable sObject.
  if (owner !== 'Global') deps.add(`CustomObject:${owner}`);
  const ownerReferences = new Set<string>();
  for (const reference of parsed.fieldReferences) {
    const dependency = layoutFieldReference(owner, reference);
    if (!dependency) continue;
    deps.add(dependency);
    if (reference.scope === 'owner') ownerReferences.add(dependency);
  }
  for (const list of parsed.relatedLists) {
    const dependency = layoutRelatedListReference(owner, list);
    if (dependency) deps.add(dependency);
  }
  addAll(deps, buttons);
  addAll(deps, parsed.visualforcePages, 'VisualforcePage');
  addAll(deps, parsed.quickActions, 'QuickAction');
  addAll(ownerReferences, parsed.quickActions, 'QuickAction');
  addAll(deps, parsed.canvasApps);
  addAll(
    deps,
    parsed.customLinks.map((link) => layoutWebLinkReference(owner, link))
  );
  addAll(optionalDependencies, buttons);
  addAll(optionalDependencies, parsed.optionalDependencies.visualforcePages, 'VisualforcePage');
  addAll(optionalDependencies, parsed.optionalDependencies.quickActions, 'QuickAction');
  addAll(optionalDependencies, parsed.optionalDependencies.canvasApps);
  addAll(
    optionalDependencies,
    parsed.optionalDependencies.customLinks.map((link) => layoutWebLinkReference(owner, link))
  );

  return {
    name: layoutName,
    sourceDigest: parsed.sourceDigest,
    type: 'Layout' as const,
    filePath,
    facts: {
      kind: 'layout',
      ownerReferences: [...ownerReferences],
      relatedLists: parsed.relatedLists,
      relatedListColumns: parsed.fieldReferences.flatMap((reference) =>
        reference.scope === 'related-list' ? [{ relatedList: reference.relatedList, column: reference.field }] : []
      ),
    },
    dependencies: deps,
    optionalDependencies,
    dependents: new Set<string>(),
    priorityBoost: 0,
  };
}

export async function parseFlexiPageComponent(filePath: string): Promise<MetadataComponent | undefined> {
  const flexipageName = path.basename(filePath, '.flexipage-meta.xml');
  const parsed = await parseFlexiPage(filePath, flexipageName);

  const deps = new Set<string>();
  addAll(deps, parsed.componentReferences.map(localComponentReference));
  const reasons = new Map<string, string>();
  for (const reference of parsed.fieldReferences) {
    const nodeId =
      reference.fieldName && reference.objectName
        ? `CustomField:${reference.objectName}.${reference.fieldName}`
        : `FlexiPageField:${parsed.sobjectType ? `${parsed.sobjectType}:` : ''}${reference.raw}`;
    deps.add(nodeId);
    reasons.set(nodeId, reference.unresolvedReason ?? `FlexiPage field ${reference.raw} resolved to ${nodeId}.`);
  }
  addAll(deps, parsed.objects, 'CustomObject');
  addAll(
    deps,
    parsed.listViews.map((view) =>
      view.objectName ? `ListView:${view.objectName}.${view.name}` : `FlexiPageListView:${view.name}`
    )
  );
  addAll(deps, parsed.recordTypeFilters, 'RecordType');
  addAll(deps, parsed.quickActions, 'QuickAction');

  return {
    name: flexipageName,
    sourceDigest: parsed.sourceDigest,
    type: 'FlexiPage' as const,
    filePath,
    dependencies: deps,
    dependencyDetails: [...deps].map((nodeId) => ({
      nodeId,
      kind: 'hard',
      source: 'parser',
      ...(parsed.componentReferences.some((reference) => localComponentReference(reference) === nodeId)
        ? { relation: 'page-component' as const }
        : {}),
      reason: reasons.get(nodeId) ?? 'Declared FlexiPage dependency',
    })),
    dependents: new Set<string>(),
    priorityBoost: 0,
  };
}

export async function parseEmailTemplateComponent(
  filePath: string,
  fileExists: (filePath: string) => Promise<boolean>
): Promise<MetadataComponent | undefined> {
  const sourceSegments = filePath.split(path.sep);
  const emailDirectory = sourceSegments.lastIndexOf('email');
  const templateName = (
    emailDirectory >= 0 ? sourceSegments.slice(emailDirectory + 1).join('/') : path.basename(filePath)
  ).replace(/\.email-meta\.xml$/, '');
  const metadataContent = await fs.readFile(filePath, 'utf-8');
  const bodyPath = filePath.replace(/-meta\.xml$/, '');
  const templateContent = (await fileExists(bodyPath)) ? await fs.readFile(bodyPath, 'utf-8') : metadataContent;
  const parsed = await parseEmailTemplate(templateName, templateContent, metadataContent);

  const deps = new Set<string>();
  parsed.dependencies.forEach((dependency) => {
    switch (dependency.type) {
      case 'visualforce_page':
        deps.add(`VisualforcePage:${dependency.name}`);
        break;
      case 'related_entity':
        deps.add(`CustomObject:${dependency.name}`);
        break;
      case 'merge_field':
        addAll(
          deps,
          classicUserMergeReferences(dependency.name, parsed) ??
            classicRegistrationMergeReferences(dependency.name, parsed) ??
            (dependency.objectName ? [`CustomObject:${dependency.objectName}`] : [])
        );
        break;
      default:
        break;
    }
  });

  return {
    name: templateName,
    type: 'EmailTemplate' as const,
    filePath,
    dependencies: deps,
    dependents: new Set<string>(),
    priorityBoost: 0,
  };
}

export async function parseVisualforceComponent(filePath: string): Promise<MetadataComponent | undefined> {
  const content = await fs.readFile(filePath, 'utf-8');
  const fileName = path.basename(filePath);
  const parsed = parseVisualforce(fileName, content);

  const deps = new Set<string>();
  parsed.dependencies.forEach((dependency) => {
    switch (dependency.type) {
      case 'apex_controller':
      case 'apex_extension':
        deps.add(`ApexClass:${dependency.name}`);
        break;
      case 'standard_controller':
        deps.add(`CustomObject:${dependency.name}`);
        break;
      case 'vf_component':
        deps.add(`VisualforceComponent:${dependency.name.replace(/^c:/i, '')}`);
        break;
      default:
        break;
    }
  });

  const componentType: 'VisualforcePage' | 'VisualforceComponent' =
    parsed.type === 'page' ? 'VisualforcePage' : 'VisualforceComponent';

  return {
    name: parsed.name,
    type: componentType,
    filePath,
    dependencies: deps,
    dependents: new Set<string>(),
    priorityBoost: 0,
  };
}
