import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { extractSingleXmlRoot } from './parser-utils.js';

type Registration = {
  label?: unknown;
  status?: unknown;
  namedCredential?: unknown;
  namedCredentialReference?: unknown;
  namedCredentialReferenceId?: unknown;
  registrationProviderType?: unknown;
  registrationProvider?: unknown;
  registrationProviderAsset?: unknown;
  catalogedApiVersion?: unknown;
};

export function parseExternalServiceRegistration(xml: string): Set<string> {
  if (XMLValidator.validate(xml) !== true) throw new Error('Invalid ExternalServiceRegistration XML');
  const parsed = new XMLParser({ parseTagValue: false }).parse(xml) as Record<string, unknown>;
  const definition = extractSingleXmlRoot<Registration>(parsed, 'ExternalServiceRegistration');
  if (typeof definition.label !== 'string' || !definition.label.trim())
    throw new Error('ExternalServiceRegistration requires a label');
  if (typeof definition.status !== 'string' || !/^(complete|incomplete)$/i.test(definition.status))
    throw new Error('ExternalServiceRegistration requires a registration status');
  if (
    definition.namedCredentialReferenceId !== undefined ||
    definition.registrationProvider !== undefined ||
    definition.registrationProviderAsset !== undefined ||
    definition.catalogedApiVersion !== undefined ||
    (definition.registrationProviderType !== undefined &&
      !['Custom', 'Standard', 'SchemaInferred'].includes(String(definition.registrationProviderType)))
  ) {
    throw new Error('ExternalServiceRegistration provider or ID binding requires unsupported dependency resolution');
  }
  const dependencies = new Set<string>();
  for (const reference of [definition.namedCredential, definition.namedCredentialReference]) {
    if (reference === undefined) continue;
    if (typeof reference !== 'string' || !/^[A-Za-z]\w*$/.test(reference))
      throw new Error('ExternalServiceRegistration requires a named credential developer name');
    dependencies.add(`NamedCredential:${reference}`);
  }
  return dependencies;
}
