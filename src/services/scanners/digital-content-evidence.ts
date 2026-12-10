import { supportsNativeDigitalContent } from '../../parsers/digital-component-parser.js';
import { supportsNativeDigitalSite } from '../../parsers/digital-site-parser.js';
import { supportsNativeDigitalRoute } from '../../parsers/digital-route-parser.js';
import { supportsNativeDigitalMobile } from '../../parsers/digital-mobile-parser.js';
import { supportsNativeDigitalBranding } from '../../parsers/digital-branding-parser.js';
import { supportsNativeDigitalAppPage } from '../../parsers/digital-app-page-parser.js';
import { supportsNativeDigitalLanguages } from '../../parsers/digital-language-parser.js';
import { isSelfContainedDigitalCss, parseDigitalStylesFile } from '../../parsers/digital-styles-parser.js';
import { digitalContentDigest, readDigitalContentSnapshot } from '../../utils/digital-content-snapshot.js';
import { digitalExperienceSource } from '../../utils/digital-experience-source.js';
import type { MetadataComponent } from '../../types/metadata.js';

export async function digitalContentEvidence(
  descriptor: string,
  descriptorJson: string,
  contentJson: string | undefined,
  resourceCount: number
): Promise<Pick<MetadataComponent, 'facts' | 'sourceDigest'>> {
  if (contentJson === undefined || !digitalExperienceSource(descriptor)?.workspace.startsWith('site/')) return {};
  const supported =
    resourceCount === 2 &&
    [
      supportsNativeDigitalContent,
      supportsNativeDigitalSite,
      supportsNativeDigitalRoute,
      supportsNativeDigitalMobile,
      supportsNativeDigitalBranding,
      supportsNativeDigitalAppPage,
      supportsNativeDigitalLanguages,
    ].some((supports) => supports(descriptorJson, contentJson));
  const style = resourceCount === 3 && parseDigitalStylesFile(descriptorJson, contentJson);
  if (!supported && !style) return {};
  const snapshot = await readDigitalContentSnapshot(descriptor);
  if (snapshot.descriptor !== descriptorJson || snapshot.content !== contentJson)
    throw new Error('Digital Experience content changed during analysis');
  if (snapshot.stylesheet && !isSelfContainedDigitalCss(snapshot.stylesheet.content)) return {};
  return {
    sourceDigest: digitalContentDigest(snapshot),
    facts: { kind: 'digital-content', isNativeValidationSupported: true },
  };
}
