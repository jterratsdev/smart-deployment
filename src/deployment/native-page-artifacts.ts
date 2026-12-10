import path from 'node:path';

export type NativePageSource = { nodeId: string; xml: string };
export type NativePageIdentity = { name: string; type: 'FlexiPage' | 'Layout' | 'DigitalExperienceBundle' };
export type NativePageArtifact = NativePageIdentity & { relativePath: string; xml: string };

/** Pages/layouts use fresh names; workspace checks retain an existing site identity. */
export function nativePageArtifact(source: NativePageSource, token: string): NativePageArtifact {
  if (!/^[a-f0-9]{24}$/.test(token)) throw new Error('Invalid native validation identity token.');
  const temporaryName = `SDValidation_${token}`;
  const workspace = /^DigitalExperienceBundle:site\/([A-Za-z]\w*)$/.exec(source.nodeId);
  if (workspace)
    return {
      name: `site/${workspace[1]}`,
      type: 'DigitalExperienceBundle',
      xml: source.xml,
      relativePath: path.join(
        'main',
        'default',
        'digitalExperiences',
        'site',
        workspace[1],
        `${workspace[1]}.digitalExperience-meta.xml`
      ),
    };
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
