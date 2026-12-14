import path from 'node:path';
import { layoutOwner } from '../dependencies/reference-policies.js';
import { nativeReportName } from '../dependencies/native-report-reference.js';
import { isExperienceResource, type ExperienceFile } from '../utils/experience-bundle-snapshot.js';
import { nativeDigitalContentIdentity } from '../utils/native-digital-content-identity.js';

export type NativePageSource = {
  nodeId: string;
  xml: string;
  experienceFiles?: ExperienceFile[];
  digitalContent?: { content: string; workspaceXml: string; stylesheet?: { fileName: string; content: string } };
};
export type NativePageIdentity = {
  name: string;
  type: 'Report' | 'ExperienceBundle' | 'FlexiPage' | 'Layout' | 'DigitalExperienceBundle' | 'DigitalExperience';
};
export type NativePageArtifact = NativePageIdentity & { relativePath: string; xml: string };

export function nativePageArtifacts(source: NativePageSource, token: string): NativePageArtifact[] {
  if (source.experienceFiles) {
    const name = /^ExperienceBundle:([A-Za-z]\w*)$/.exec(source.nodeId)?.[1];
    if (
      !name ||
      !source.experienceFiles.length ||
      source.experienceFiles.some((f) => !isExperienceResource(f.relativePath))
    )
      throw new Error('Invalid ExperienceBundle payload');
    const base = path.join('main', 'default', 'experiences', name);
    const identity = { name, type: 'ExperienceBundle' as const };
    return [
      { ...identity, relativePath: base + '.site-meta.xml', xml: source.xml },
      ...source.experienceFiles.map((f) => ({
        ...identity,
        relativePath: path.join(base, f.relativePath),
        xml: f.content,
      })),
    ];
  }
  if (!source.digitalContent) return [nativePageArtifact(source, token)];
  const parsed = source.nodeId.startsWith('DigitalExperience:')
    ? nativeDigitalContentIdentity(source.nodeId.slice('DigitalExperience:'.length))
    : undefined;
  if (!parsed) throw new Error('Unsupported native Digital Experience content identity');
  const { workspace, contentType, apiName: name } = parsed;
  const directory = path.join('main', 'default', 'digitalExperiences', workspace, contentType, name);
  const identity = { name: source.nodeId.slice('DigitalExperience:'.length), type: 'DigitalExperience' as const };
  const css = source.digitalContent.stylesheet;
  if (css && (contentType !== 'sfdc_cms__styles' || !/^[A-Za-z][\w.-]*\.css$/.test(css.fileName)))
    throw new Error('Invalid native stylesheet resource identity');
  if (contentType === 'sfdc_cms__styles' && !css)
    throw new Error('Native stylesheet validation requires its CSS payload');
  return [
    nativePageArtifact(
      { nodeId: `DigitalExperienceBundle:${workspace}`, xml: source.digitalContent.workspaceXml },
      token
    ),
    { ...identity, relativePath: path.join(directory, '_meta.json'), xml: source.xml },
    { ...identity, relativePath: path.join(directory, 'content.json'), xml: source.digitalContent.content },
    ...(css ? [{ ...identity, relativePath: path.join(directory, css.fileName), xml: css.content }] : []),
  ];
}

/** Pages/layouts use fresh names; workspace checks retain an existing site identity. */
export function nativePageArtifact(source: NativePageSource, token: string): NativePageArtifact {
  if (!/^[a-f0-9]{24}$/.test(token)) throw new Error('Invalid native validation identity token.');
  const temporaryName = `SDValidation_${token}`;
  const report = nativeReportName(source.nodeId);
  if (report)
    return {
      name: report,
      type: 'Report',
      relativePath: path.join('main', 'default', 'reports', report + '.report-meta.xml'),
      xml: source.xml,
    };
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
  const layout = source.nodeId.startsWith('Layout:') ? layoutOwner(source.nodeId.slice('Layout:'.length)) : undefined;
  if (!layout) throw new Error('Unsupported native validation source identity.');
  const name = `${layout}-${temporaryName}`;
  return {
    name,
    type: 'Layout',
    xml: source.xml,
    relativePath: path.join('main', 'default', 'layouts', `${name}.layout-meta.xml`),
  };
}
