import path from 'node:path';

export type NativePageSource = { nodeId: string; xml: string };
export type NativePageIdentity = { name: string; type: 'FlexiPage' | 'Layout' };
export type NativePageArtifact = NativePageIdentity & { relativePath: string; xml: string };

/** Temporary names retain the layout owner; caller supplies a fresh safe token. */
export function nativePageArtifact(source: NativePageSource, token: string): NativePageArtifact {
  if (!/^[a-f0-9]{24}$/.test(token)) throw new Error('Invalid native validation identity token.');
  const temporaryName = `SDValidation_${token}`;
  if (/^FlexiPage:.+$/.test(source.nodeId))
    return {
      name: temporaryName,
      type: 'FlexiPage',
      xml: source.xml,
      relativePath: path.join('main', 'default', 'flexipages', `${temporaryName}.flexipage-meta.xml`),
    };
  const layout = /^Layout:(User|Case|[A-Za-z]\w*__mdt)-.+$/.exec(source.nodeId);
  if (!layout) throw new Error('Unsupported native validation source identity.');
  const name = `${layout[1]}-${temporaryName}`;
  return {
    name,
    type: 'Layout',
    xml: source.xml,
    relativePath: path.join('main', 'default', 'layouts', `${name}.layout-meta.xml`),
  };
}
