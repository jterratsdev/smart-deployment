import * as path from 'node:path';

export function digitalStyleReference(workspace: string, fileName: string): string {
  return `DigitalExperienceStyle:${encodeURIComponent(workspace)}:${encodeURIComponent(fileName)}`;
}

export function digitalRouteUrlReference(workspace: string, url: string): string {
  return `DigitalExperienceRouteUrl:${encodeURIComponent(workspace)}:${encodeURIComponent(url)}`;
}

export type DigitalExperienceSource = {
  type: 'DigitalExperienceBundle' | 'DigitalExperience';
  name: string;
  workspace: string;
  directory: string;
};

/** Workspace descriptors and individual content descriptors are distinct native members. */
export function digitalExperienceSource(filePath: string): DigitalExperienceSource | undefined {
  const segments = filePath.split(path.sep);
  const index = segments.lastIndexOf('digitalExperiences');
  if (index < 0) return undefined;
  const parts = segments.slice(index + 1);
  const [kind, workspace] = parts;
  if (!['site', 'marketing', 'general'].includes(kind) || !workspace || workspace === '.' || workspace === '..')
    return undefined;
  const name = `${kind}/${workspace}`;
  if (parts.length === 3 && parts[2] === `${workspace}.digitalExperience-meta.xml`)
    return { type: 'DigitalExperienceBundle', name, workspace: name, directory: path.dirname(filePath) };
  if (
    parts.length !== 5 ||
    parts[4] !== '_meta.json' ||
    parts.slice(2, 4).some((part) => !part || part === '.' || part === '..')
  )
    return undefined;
  return {
    type: 'DigitalExperience',
    name: `${name}.${parts[2]}/${parts[3]}`,
    workspace: name,
    directory: path.dirname(filePath),
  };
}
