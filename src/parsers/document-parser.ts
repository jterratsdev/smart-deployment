import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { extractSingleXmlRoot } from './parser-utils.js';

type DocumentDefinition = { internalUseOnly?: string; public?: string };
type FolderDefinition = {
  name?: string;
  accessType?: string;
  publicFolderAccess?: string;
  folderShares?: unknown;
  sharedTo?: unknown;
};

export function parseDocument(xml: string): void {
  const document = parseRoot<DocumentDefinition>(xml, 'Document');
  if (![document.internalUseOnly, document.public].every((flag) => ['true', 'false', '1', '0'].includes(flag ?? '')))
    throw new Error('Document requires boolean internalUseOnly and public flags');
  if (['true', '1'].includes(document.internalUseOnly!) && ['true', '1'].includes(document.public!))
    throw new Error('Document cannot be both public and internalUseOnly');
}

export function parseDocumentFolder(name: string, xml: string): Set<string> {
  const folder = parseRoot<FolderDefinition>(xml, 'DocumentFolder');
  if (typeof folder.name !== 'string' || !folder.name.trim()) throw new Error('DocumentFolder requires a name');
  if (!['Public', 'PublicInternal', 'Hidden', 'Shared'].includes(folder.accessType ?? ''))
    throw new Error('Invalid DocumentFolder accessType');
  if (folder.publicFolderAccess !== undefined && !['ReadOnly', 'ReadWrite'].includes(folder.publicFolderAccess))
    throw new Error('Invalid DocumentFolder publicFolderAccess');
  return new Set(
    folder.accessType === 'Shared' || folder.folderShares !== undefined || folder.sharedTo !== undefined
      ? [`DocumentFolderSharing:${encodeURIComponent(name)}`]
      : []
  );
}

function parseRoot<T extends Record<string, unknown>>(xml: string, root: string): T {
  if (XMLValidator.validate(xml) !== true) throw new Error(`Invalid ${root} XML`);
  return extractSingleXmlRoot<T>(new XMLParser({ parseTagValue: false }).parse(xml) as Record<string, unknown>, root);
}
