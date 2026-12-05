import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { glob as globAsync } from 'glob';
import {
  groupCustomMetadataWithRecords,
  parseCustomMetadataRecord,
  parseCustomMetadataType,
} from '../../parsers/custom-metadata-parser.js';
import { buildDynamicQueryDependencyReferences } from '../../dependencies/dynamic-query-dependency-references.js';
import { parseCustomObject } from '../../parsers/custom-object-parser.js';
import type { MetadataComponent, MetadataDependencyReference } from '../../types/metadata.js';
import { parseSalesforceMetadata, parseXml, validateXml } from '../../utils/xml.js';
import { bindConfiguredQueryApis } from './configured-query-api.js';

export async function parseBusinessProcessComponent(filePath: string): Promise<MetadataComponent> {
  const objectName = path.basename(path.dirname(path.dirname(filePath)));
  const memberName = path.basename(filePath, '.businessProcess-meta.xml');
  const parsed = await parseSalesforceMetadata<{ BusinessProcess?: { fullName?: string } }>(filePath);
  if (parsed.BusinessProcess?.fullName !== memberName) {
    throw new Error(`BusinessProcess fullName does not match file name: ${memberName}`);
  }
  return {
    name: `${objectName}.${memberName}`,
    type: 'BusinessProcess',
    filePath,
    dependencies: new Set([`CustomObject:${objectName}`]),
    dependents: new Set<string>(),
    priorityBoost: 0,
  };
}

export async function parseCustomFieldComponent(filePath: string): Promise<MetadataComponent> {
  const objectName = path.basename(path.dirname(path.dirname(filePath)));
  const fieldName = path.basename(filePath, '.field-meta.xml');
  const parsed = await parseSalesforceMetadata<{
    CustomField?: { fullName?: string; valueSet?: { valueSetName?: string } };
  }>(filePath);
  if (parsed.CustomField?.fullName !== fieldName) {
    throw new Error(`CustomField fullName does not match file name: ${fieldName}`);
  }
  const valueSet = parsed.CustomField.valueSet;
  const valueSetName = valueSet?.valueSetName;
  if (
    Array.isArray(valueSet) ||
    (valueSetName !== undefined && (typeof valueSetName !== 'string' || !/^[A-Za-z][\w]*$/.test(valueSetName)))
  ) {
    throw new Error(`Invalid global value set reference for field: ${fieldName}`);
  }

  return {
    name: `${objectName}.${fieldName}`,
    type: 'CustomField',
    filePath,
    dependencies: new Set<string>(valueSetName ? [`GlobalValueSet:${valueSetName}`] : []),
    dependents: new Set<string>(),
    priorityBoost: 0,
  };
}

export async function parseCustomObjectComponent(objectDir: string): Promise<MetadataComponent | undefined> {
  const objectName = path.basename(objectDir);
  const objectFile = path.join(objectDir, `${objectName}.object-meta.xml`);

  try {
    await fs.access(objectFile);
  } catch {
    return undefined;
  }

  const content = await fs.readFile(objectFile, 'utf-8');
  const parsed = await parseCustomObject(objectName, content);

  const deps = new Set<string>();
  parsed.dependencies.forEach((dependency) => {
    if (
      (dependency.type === 'lookup_field' || dependency.type === 'master_detail_field') &&
      dependency.referencedObject
    ) {
      deps.add(dependency.referencedObject);
    }
  });
  const overrideActions = new Map<string, Set<string>>();
  for (const override of parsed.actionOverrides ?? []) {
    if (override.type === 'Flexipage' && typeof override.content === 'string' && override.content.trim()) {
      const nodeId = `FlexiPage:${override.content.trim()}`;
      deps.add(nodeId);
      if (!overrideActions.has(nodeId)) overrideActions.set(nodeId, new Set());
      overrideActions.get(nodeId)!.add(override.actionName);
    }
  }

  return {
    name: objectName,
    type: 'CustomObject' as const,
    filePath: objectFile,
    dependencies: deps,
    dependencyDetails: [...deps].map((nodeId) => ({
      nodeId,
      kind: 'hard',
      source: 'parser',
      ...(overrideActions.get(nodeId)?.size === 1 && overrideActions.get(nodeId)?.has('View')
        ? { relation: 'view-override' as const }
        : {}),
    })),
    dependents: new Set<string>(),
    priorityBoost: 0,
    facts: {
      kind: 'custom-object-sharing-model',
      sharingModel: parsed.sharingModel,
      externalSharingModel: parsed.externalSharingModel,
    },
  };
}

export async function parseCustomMetadataRecordComponent(filePath: string): Promise<MetadataComponent> {
  const fullName = path.basename(filePath, '.md-meta.xml');
  const identity = /^([A-Za-z]\w*)\.([A-Za-z]\w*)$/.exec(fullName);
  if (!identity) throw new Error(`Invalid custom metadata record name: ${fullName}`);
  const content = await fs.readFile(filePath, 'utf-8');
  if (validateXml(content) !== true) throw new Error(`Invalid custom metadata record XML: ${fullName}`);
  const root = parseXml<{ CustomMetadata?: unknown }>(content);
  if (root.CustomMetadata === undefined) throw new Error(`Expected CustomMetadata root: ${fullName}`);
  const record = await parseCustomMetadataRecord(fullName, content);
  const typeName = identity[1].endsWith('__mdt') ? identity[1] : `${identity[1]}__mdt`;
  record.dynamicQueryReferences = await bindConfiguredQueryApis(
    path.dirname(path.dirname(filePath)),
    typeName,
    record.dynamicQueryReferences
  );
  const dependencyDetails = buildCustomMetadataRecordDependencyDetails(typeName, record, 'CustomObject');
  return {
    name: fullName,
    type: 'CustomMetadataRecord',
    filePath,
    dependencies: new Set(dependencyDetails.map((dependency) => dependency.nodeId)),
    dependencyDetails,
    dependents: new Set<string>(),
    priorityBoost: 0,
  };
}

export async function parseCustomMetadataComponents(cmtDir: string): Promise<MetadataComponent[]> {
  const typeName = path.basename(cmtDir);
  const typeFile = path.join(cmtDir, `${typeName}.md-meta.xml`);

  const content = await fs.readFile(typeFile, 'utf-8');
  const parsedType = await parseCustomMetadataType(typeName, content);
  const recordFiles = (
    await globAsync(path.join(cmtDir, '*.md'), {
      absolute: true,
    })
  ).filter((recordFile) => path.basename(recordFile) !== path.basename(typeFile));
  const records = await Promise.all(
    recordFiles.map(async (recordFile) => {
      const recordContent = await fs.readFile(recordFile, 'utf-8');
      const recordName = path.basename(recordFile, '.md');
      return parseCustomMetadataRecord(recordName, recordContent);
    })
  );
  const grouped = groupCustomMetadataWithRecords(parsedType, records);

  const deps = new Set<string>();
  for (const dependency of grouped.dependencies) {
    switch (dependency.type) {
      case 'relationship_field':
      case 'lookup_reference':
        if (dependency.referencedObject) {
          deps.add(dependency.referencedObject);
        }
        break;
      case 'record':
        deps.add(`CustomMetadataRecord:${dependency.name}`);
        break;
      default:
        break;
    }
  }

  return [
    {
      name: typeName,
      type: 'CustomMetadata' as const,
      filePath: typeFile,
      dependencies: deps,
      dependents: new Set<string>(),
      priorityBoost: 0,
    },
    ...grouped.records.map((record) => {
      const dependencyDetails = buildCustomMetadataRecordDependencyDetails(typeName, record);

      return {
        name: record.fullName,
        type: 'CustomMetadataRecord' as const,
        filePath: path.join(cmtDir, `${record.fullName}.md`),
        dependencies: new Set<string>(dependencyDetails.map((dependency) => dependency.nodeId)),
        dependencyDetails,
        dependents: new Set<string>(),
        priorityBoost: 0,
      };
    }),
  ];
}

function buildCustomMetadataRecordDependencyDetails(
  typeName: string,
  record: { dynamicQueryReferences: Parameters<typeof buildDynamicQueryDependencyReferences>[0] },
  metadataType: 'CustomMetadata' | 'CustomObject' = 'CustomMetadata'
): MetadataDependencyReference[] {
  return [
    {
      nodeId: `${metadataType}:${typeName}`,
      kind: 'hard',
      source: 'parser',
      reason: 'Declared custom metadata type dependency',
    },
    ...buildDynamicQueryDependencyReferences(record.dynamicQueryReferences),
    ...record.dynamicQueryReferences
      .filter((reference) => reference.api === 'tooling' && reference.source?.fieldName)
      .map((reference) => ({
        nodeId: `CustomField:${typeName}.${reference.source!.fieldName!}`,
        kind: 'hard' as const,
        source: 'parser' as const,
        reason: 'Field definition declares the configured query API',
      })),
  ];
}
