import { XMLParser, XMLValidator } from 'fast-xml-parser';

export type UiDefinitionType = 'QuickAction' | 'CustomApplication' | 'CustomTab' | 'WebLink' | 'RecordType';
type Override = { type?: string; content?: string };
type UiDefinition = {
  targetObject?: string;
  targetRecordType?: string;
  targetParentField?: string;
  lightningComponent?: string;
  lightningWebComponent?: string;
  flowDefinition?: string;
  page?: string;
  lwcComponent?: string;
  auraComponent?: string;
  flexiPage?: string;
  customObject?: string;
  tabs?: string | string[];
  defaultLandingTab?: string;
  utilityBar?: string;
  actionOverrides?: Override | Override[];
  profileActionOverrides?: Override | Override[];
  businessProcess?: string;
  picklistValues?: { picklist?: string } | Array<{ picklist?: string }>;
};

function many<T>(value: T | T[] | undefined): T[] {
  return value === undefined ? [] : Array.isArray(value) ? value : [value];
}

/** Extract explicit metadata references; URLs, formulas and display text are not
 * guessed as component identities. Missing target definitions remain external.
 */
export function parseUiDefinition(type: UiDefinitionType, name: string, xml: string): Set<string> {
  if (XMLValidator.validate(xml) !== true) throw new Error(`Invalid ${type} XML`);
  const document = new XMLParser({ parseTagValue: false }).parse(xml) as Partial<
    Record<UiDefinitionType, UiDefinition>
  >;
  const definition = document[type];
  if (!definition || typeof definition !== 'object') throw new Error(`Missing ${type} root`);
  const dependencies = new Set<string>();
  const add = (kind: string, value?: string): void => {
    if (value?.trim()) dependencies.add(`${kind}:${value.trim()}`);
  };
  const owner = name.includes('.') ? name.slice(0, name.indexOf('.')) : undefined;
  if (owner && ['QuickAction', 'WebLink', 'RecordType'].includes(type)) add('CustomObject', owner);
  add('CustomObject', definition.targetObject);
  add('VisualforcePage', definition.page);
  add('LightningComponentBundle', definition.lightningWebComponent ?? definition.lwcComponent);
  const aura = definition.lightningComponent ?? definition.auraComponent;
  add('AuraDefinitionBundle', aura?.replace(/^c:/, ''));
  add('FlexiPage', definition.flexiPage ?? definition.utilityBar);
  add('Flow', definition.flowDefinition);
  if (type === 'CustomTab' && definition.customObject === 'true') add('CustomObject', name);
  for (const tab of many(definition.tabs)) add('CustomTab', tab);
  add('CustomTab', definition.defaultLandingTab);
  const target = definition.targetObject ?? owner;
  addSchemaReferences(definition, owner, target, add, type);
  addOverrideReferences(definition, add);
  return dependencies;
}

function addSchemaReferences(
  definition: UiDefinition,
  owner: string | undefined,
  target: string | undefined,
  add: (kind: string, value?: string) => void,
  type: UiDefinitionType
): void {
  if (definition.targetRecordType) {
    add(
      'RecordType',
      definition.targetRecordType.includes('.') || !target
        ? definition.targetRecordType
        : `${target}.${definition.targetRecordType}`
    );
  }
  if (target && definition.targetParentField) {
    const field = definition.targetParentField;
    if (type === 'QuickAction' && !/(?:__c|Id)$/.test(field)) add('QuickActionParentField', `${target}:${field}`);
    else add('CustomField', `${target}.${field}`);
  }
  if (owner && definition.businessProcess) add('BusinessProcess', `${owner}.${definition.businessProcess}`);
  for (const values of many(definition.picklistValues)) {
    if (owner && values.picklist) add('CustomField', `${owner}.${values.picklist}`);
  }
}

function addOverrideReferences(definition: UiDefinition, add: (kind: string, value?: string) => void): void {
  const overrideTypes: Readonly<Record<string, string>> = {
    Flexipage: 'FlexiPage',
    LightningComponent: 'AuraDefinitionBundle',
    Visualforce: 'VisualforcePage',
  };
  for (const override of [...many(definition.actionOverrides), ...many(definition.profileActionOverrides)]) {
    const kind = overrideTypes[override.type ?? ''];
    if (kind) add(kind, override.content);
  }
}
