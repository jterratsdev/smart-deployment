import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { extractSingleXmlRoot, normalizeArray } from './parser-utils.js';

type FolderDefinition = {
  folderShares?: { sharedTo?: string; sharedToType?: string } | Array<{ sharedTo?: string; sharedToType?: string }>;
};

export function parseReportFolderShares(xml: string): Array<{ principal: string; type: string }> {
  return parseMetadataFolderShares(xml, 'ReportFolder');
}

export function parseMetadataFolderShares(
  xml: string,
  root: 'ReportFolder' | 'DashboardFolder'
): Array<{ principal: string; type: string }> {
  if (XMLValidator.validate(xml) !== true) throw new Error(`Invalid ${root} XML`);
  const definition = extractSingleXmlRoot<FolderDefinition>(
    new XMLParser({ parseTagValue: false }).parse(xml) as Record<string, unknown>,
    root
  );
  return normalizeArray(definition.folderShares).map((share) => {
    if (
      typeof share.sharedTo !== 'string' ||
      !share.sharedTo.trim() ||
      typeof share.sharedToType !== 'string' ||
      !share.sharedToType.trim()
    ) {
      throw new Error(`${root} share requires principal and type`);
    }
    return { principal: share.sharedTo, type: share.sharedToType };
  });
}
