import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { extractSingleXmlRoot } from './parser-utils.js';

type TrustedOriginType = 'CorsWhitelistOrigin' | 'CspTrustedSite';
const CSP_FLAGS = [
  'isActive',
  'canAccessCamera',
  'canAccessMicrophone',
  'isApplicableToConnectSrc',
  'isApplicableToFontSrc',
  'isApplicableToFrameSrc',
  'isApplicableToImgSrc',
  'isApplicableToMediaSrc',
  'isApplicableToStyleSrc',
];

/** Preserve vendor URL patterns and directives; this parser does not infer runtime trust or reachability. */
export function parseTrustedOrigin(xml: string, type: TrustedOriginType): Set<string> {
  if (XMLValidator.validate(xml) !== true) throw new Error(`Invalid ${type} XML`);
  const parsed = new XMLParser({ parseTagValue: false }).parse(xml) as Record<string, unknown>;
  const definition = extractSingleXmlRoot<Record<string, unknown>>(parsed, type);
  const urlField = type === 'CorsWhitelistOrigin' ? 'urlPattern' : 'endpointUrl';
  const url = definition[urlField];
  if (typeof url !== 'string' || !url.trim()) throw new Error(`${type} requires a single nonempty ${urlField}`);
  if (type === 'CspTrustedSite') {
    if (definition.isActive === undefined) throw new Error('CspTrustedSite requires isActive');
    for (const flag of CSP_FLAGS) {
      const value = definition[flag];
      if (value !== undefined && (typeof value !== 'string' || !['true', 'false', '1', '0'].includes(value)))
        throw new Error(`CspTrustedSite requires a boolean ${flag}`);
    }
  }
  return new Set();
}
