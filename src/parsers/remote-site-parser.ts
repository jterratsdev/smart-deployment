import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { extractSingleXmlRoot } from './parser-utils.js';

export function parseRemoteSite(xml: string): Set<string> {
  if (XMLValidator.validate(xml) !== true) throw new Error('Invalid RemoteSiteSetting XML');
  const parsed = new XMLParser({ parseTagValue: false }).parse(xml) as Record<string, unknown>;
  const definition = extractSingleXmlRoot<{
    isActive?: string;
    disableProtocolSecurity?: string;
    url?: string;
  }>(parsed, 'RemoteSiteSetting');
  for (const flag of [definition.isActive, definition.disableProtocolSecurity]) {
    if (!['true', 'false', '1', '0'].includes(flag ?? ''))
      throw new Error('RemoteSiteSetting requires boolean activation and protocol security flags');
  }
  if (typeof definition.url !== 'string' || !URL.canParse(definition.url))
    throw new Error('RemoteSiteSetting requires a valid URL');
  if (!['http:', 'https:'].includes(new URL(definition.url).protocol))
    throw new Error('RemoteSiteSetting requires an HTTP or HTTPS URL');
  return new Set();
}
