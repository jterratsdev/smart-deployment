import { XMLParser, XMLValidator } from 'fast-xml-parser';

function xmlRoot(xml: string, name: string): Record<string, unknown> {
  if (XMLValidator.validate(xml) !== true) throw new Error(`Invalid ${name} XML`);
  const document = new XMLParser({ parseTagValue: false }).parse(xml) as Record<string, unknown>;
  return record(document[name], name);
}

function record(value: unknown, name: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`Invalid ${name} object`);
  return value as Record<string, unknown>;
}

function requiredText(value: unknown, name: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`Missing ${name}`);
  return value;
}

export function parseDigitalWorkspace(xml: string): { isNativeValidationSupported: boolean } {
  const root = xmlRoot(xml, 'DigitalExperienceBundle');
  requiredText(root.label, 'workspace label');
  const supported =
    Object.keys(root).every((key) =>
      ['label', 'description', 'digitalExperienceFolderShares', 'modules'].includes(key)
    ) &&
    (root.description === undefined || typeof root.description === 'string') &&
    (root.digitalExperienceFolderShares === undefined || root.digitalExperienceFolderShares === '') &&
    supportedWorkspaceModules(root.modules);
  return { isNativeValidationSupported: supported };
}

function supportedWorkspaceModules(value: unknown): boolean {
  if (value === undefined || value === '') return true;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const collection = value as Record<string, unknown>;
  if (Object.keys(collection).some((key) => key !== 'module')) return false;
  const modules = Array.isArray(collection.module) ? collection.module : [collection.module];
  return modules.every((module: unknown) => {
    if (!module || typeof module !== 'object' || Array.isArray(module)) return false;
    const fields = module as Record<string, unknown>;
    return (
      Object.keys(fields).every((key) => ['fullyQualifiedName', 'status'].includes(key)) &&
      typeof fields.fullyQualifiedName === 'string' &&
      /^sfdc_cms__[A-Za-z]\w*$/.test(fields.fullyQualifiedName) &&
      (fields.status === 'ENABLED' || fields.status === 'DISABLED')
    );
  });
}

export function parseDigitalContentMetadata(json: string, contentType: string, apiName: string): void {
  const root = record(JSON.parse(json), 'DigitalExperience descriptor');
  if (root.type !== contentType || root.apiName !== apiName || typeof root.path !== 'string')
    throw new Error('DigitalExperience descriptor does not match its source identity');
}

export function parseDigitalContent(json: string, contentType: string): void {
  const root = record(JSON.parse(json), 'DigitalExperience content');
  if (root.type !== contentType) throw new Error('DigitalExperience content type does not match its descriptor');
}

export function parseDigitalAppTheme(json: string): string | undefined {
  const root = record(JSON.parse(json), 'DigitalExperience content');
  if (root.type !== 'sfdc_cms__appPage') return undefined;
  const body = record(root.contentBody, 'DigitalExperience app page content');
  const theme = requiredText(body.currentThemeId, 'app page currentThemeId');
  if (!/^[A-Za-z]\w*$/.test(theme)) throw new Error('Invalid Digital Experience active theme identity');
  return theme;
}

export type DigitalConfigFacts = { workspace: string; label: string; isSiteContextSupported: boolean };

export function parseDigitalConfig(xml: string): DigitalConfigFacts {
  const root = xmlRoot(xml, 'DigitalExperienceConfig');
  const label = requiredText(root.label, 'configuration label');
  const space = requiredText(root.space, 'configuration space');
  if (!/^(?:site|marketing|general)\/[^./\\:]+$/.test(space)) throw new Error('Invalid DigitalExperienceConfig space');
  return { workspace: space, label, isSiteContextSupported: space.startsWith('site/') && supportedSiteContext(root) };
}

function supportedSiteContext(root: Record<string, unknown>): boolean {
  if (Object.keys(root).some((key) => !['label', 'site', 'space'].includes(key))) return false;
  if (root.site === '') return true;
  if (!root.site || typeof root.site !== 'object' || Array.isArray(root.site)) return false;
  const site = root.site as Record<string, unknown>;
  return Object.keys(site).every((key) => key === 'urlPathPrefix' && typeof site[key] === 'string');
}
