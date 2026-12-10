import { lstat, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import * as path from 'node:path';
import {
  parseDigitalWorkspace,
  parseDigitalContentMetadata,
  parseDigitalContent,
  parseDigitalConfig,
  parseDigitalAppTheme,
} from '../../parsers/digital-experience-parser.js';
import {
  digitalExperienceSource,
  digitalRouteUrlReference,
  digitalStyleReference,
} from '../../utils/digital-experience-source.js';
import { parseDigitalAppStyles } from '../../parsers/digital-app-page-parser.js';
import { parseDigitalMobileRoutePaths } from '../../parsers/digital-navigation-parser.js';
import { parseDigitalThemeLinks } from '../../parsers/digital-theme-parser.js';
import { parseDigitalRoute } from '../../parsers/digital-route-parser.js';
import { parseDigitalComponentDefinitions } from '../../parsers/digital-component-parser.js';
import type { MetadataComponent } from '../../types/metadata.js';
import { digitalContentEvidence } from './digital-content-evidence.js';
import { bindDigitalRouteUrls } from './digital-route-url-bindings.js';
import { bindDigitalStyles } from './digital-style-bindings.js';
import { buildScannerError, findDirectories, findFiles } from './scanner-runtime.js';
import { bindDigitalAppPages, bindDigitalRouteSites } from './digital-app-bindings.js';

type Ignore = (file: string) => boolean;

export async function scanDigitalExperiences(
  packagePath: string,
  errors: string[],
  shouldIgnore: Ignore
): Promise<MetadataComponent[]> {
  const [directories, configs] = await Promise.all([
    findDirectories(packagePath, '**/digitalExperiences/*/*'),
    findFiles(packagePath, '**/digitalExperienceConfigs/*.digitalExperienceConfig-meta.xml'),
  ]);
  const groups = await Promise.all(
    [...directories, ...configs].map(async (file) => {
      if (shouldIgnore(file)) return [];
      try {
        return configs.includes(file) ? [await configComponent(file)] : await workspaceComponents(file, shouldIgnore);
      } catch (error) {
        errors.push(buildScannerError('DigitalExperienceBundle', file, error));
        return [];
      }
    })
  );
  const components = groups.flat();
  bindSiteConfigurations(components, errors);
  bindDigitalAppPages(components, errors);
  bindDigitalRouteSites(components, errors);
  await bindDigitalRouteUrls(components, errors);
  await bindDigitalStyles(components, errors);
  return components;
}

function bindSiteConfigurations(components: MetadataComponent[], errors: string[]): void {
  for (const bundle of components.filter(
    (item) => item.type === 'DigitalExperienceBundle' && item.name.startsWith('site/')
  )) {
    const bundleId = `DigitalExperienceBundle:${bundle.name}`;
    const configs = components.filter(
      (item) => item.type === 'DigitalExperienceConfig' && item.dependencies.has(bundleId)
    );
    if (configs.length > 1) {
      errors.push(
        buildScannerError(
          'DigitalExperienceConfig',
          bundle.filePath,
          new Error('Multiple Digital Experience configs reference the same site workspace')
        )
      );
      continue;
    }
    if (configs.length !== 1) continue;
    const config = configs[0];
    const configId = `DigitalExperienceConfig:${config.name}`;
    // Metadata API requires the config when creating a site workspace; both can be submitted together.
    for (const [member, nodeId] of [
      [bundle, configId],
      [config, bundleId],
    ] as const) {
      member.dependencies.add(nodeId);
      member.dependencyDetails = [
        ...(member.dependencyDetails ?? []).filter((detail) => detail.nodeId !== nodeId),
        {
          nodeId,
          kind: 'hard',
          source: 'parser',
          executionConstraint: 'same-transaction-allowed',
        },
      ];
    }
  }
}

async function workspaceComponents(directory: string, shouldIgnore: Ignore): Promise<MetadataComponent[]> {
  const descriptor = path.join(directory, `${path.basename(directory)}.digitalExperience-meta.xml`);
  const identity = digitalExperienceSource(descriptor);
  if (identity?.type !== 'DigitalExperienceBundle')
    throw new Error('Unsupported Digital Experience workspace source path');
  const files = await regularFiles(directory);
  if (files.length && files.every(shouldIgnore)) return [];
  if (shouldIgnore(descriptor))
    throw new Error('Digital Experience workspace descriptor is ignored while content is included');
  const xml = await readFile(descriptor, 'utf8');
  const workspaceFacts = parseDigitalWorkspace(xml);
  const items = new Map<string, string[]>();
  for (const file of files.filter((candidate) => candidate !== descriptor)) {
    const parts = path.relative(directory, file).split(path.sep);
    if (parts.length < 3) throw new Error('Digital Experience content is outside a content item');
    const item = path.join(directory, parts[0], parts[1]);
    if (!items.has(item)) items.set(item, []);
    items.get(item)!.push(file);
  }
  const contents = await Promise.all(
    [...items].map(([item, resources]) => contentComponent(item, resources, shouldIgnore))
  );
  return [
    {
      ...component(
        'DigitalExperienceBundle',
        identity.name,
        descriptor,
        new Set([`DigitalExperienceWorkspaceConfiguration:${encodeURIComponent(identity.name)}`])
      ),
      sourceDigest: createHash('sha256').update(xml).digest('hex'),
      facts: { kind: 'digital-workspace', ...workspaceFacts },
    },
    ...contents.filter((item): item is MetadataComponent => item !== undefined),
  ];
}

async function regularFiles(directory: string): Promise<string[]> {
  const paths = await findFiles(directory, '**/*');
  const entries = await Promise.all(paths.map(async (file) => ({ file, info: await lstat(file) })));
  if (entries.some((entry) => entry.info.isSymbolicLink()))
    throw new Error('Digital Experience source contains a symbolic link');
  return entries.filter((entry) => entry.info.isFile()).map((entry) => entry.file);
}

async function contentComponent(
  directory: string,
  files: string[],
  shouldIgnore: Ignore
): Promise<MetadataComponent | undefined> {
  if (shouldIgnore(directory) || files.every(shouldIgnore)) return undefined;
  if (files.some(shouldIgnore)) throw new Error('Partial Digital Experience content items are unsupported');
  const descriptor = path.join(directory, '_meta.json');
  const identity = digitalExperienceSource(descriptor);
  if (identity?.type !== 'DigitalExperience' || !files.includes(descriptor))
    throw new Error('Digital Experience content descriptor is missing');
  if (files.length < 2) throw new Error('Digital Experience content item has no content');
  const contentType = path.basename(path.dirname(directory));
  const descriptorJson = await readFile(descriptor, 'utf8');
  parseDigitalContentMetadata(descriptorJson, contentType, path.basename(directory));
  const json = path.join(directory, 'content.json');
  const contentJson = files.includes(json) ? await readFile(json, 'utf8') : undefined;
  if (contentJson !== undefined) parseDigitalContent(contentJson, contentType);
  const theme = contentJson === undefined ? undefined : parseDigitalAppTheme(contentJson);
  const route = contentJson === undefined ? undefined : parseDigitalRoute(contentJson);
  const links =
    files.length === 2 && contentJson !== undefined && identity.workspace.startsWith('site/')
      ? parseDigitalThemeLinks(descriptorJson, contentJson)
      : undefined;
  const result = component(
    'DigitalExperience',
    identity.name,
    descriptor,
    new Set([
      `DigitalExperienceBundle:${identity.workspace}`,
      ...(theme ? [`DigitalExperience:${identity.workspace}.sfdc_cms__theme/${theme}`] : []),
      ...(route ? [`DigitalExperience:${identity.workspace}.sfdc_cms__view/${route.view}`] : []),
      ...(contentJson === undefined
        ? []
        : parseDigitalAppStyles(contentJson).map((fileName) => digitalStyleReference(identity.workspace, fileName))),
      ...(contentJson === undefined
        ? []
        : parseDigitalMobileRoutePaths(contentJson).map((url) => digitalRouteUrlReference(identity.workspace, url))),
      ...(contentJson === undefined ? [] : parseDigitalComponentDefinitions(contentJson).map(componentReference)),
      ...(links
        ? links.map((link) => `DigitalExperience:${identity.workspace}.${link}`)
        : [`DigitalExperienceContentConfiguration:${encodeURIComponent(identity.name)}`]),
    ])
  );
  Object.assign(result, await digitalContentEvidence(descriptor, descriptorJson, contentJson, files.length));
  return result;
}

function componentReference(definition: string): string {
  return definition.startsWith('c:')
    ? `LightningComponentBundle:${definition.slice(2)}`
    : `ExperienceComponent:${encodeURIComponent(definition)}`;
}

async function configComponent(filePath: string): Promise<MetadataComponent> {
  const { workspace, label, isSiteContextSupported } = parseDigitalConfig(await readFile(filePath, 'utf8'));
  const name = path.basename(filePath, '.digitalExperienceConfig-meta.xml');
  const dependencies = new Set([`DigitalExperienceBundle:${workspace}`]);
  if (!isSiteContextSupported) dependencies.add(`DigitalExperienceSiteContext:${encodeURIComponent(name)}`);
  const config = component('DigitalExperienceConfig', name, filePath, dependencies);
  if (workspace.startsWith('site/')) {
    const nodeId = `Network:${label}`;
    dependencies.add(nodeId);
    config.dependencyDetails = [
      ...(config.dependencyDetails ?? []),
      { nodeId, kind: 'hard', source: 'parser', executionConstraint: 'must-exist-before' },
    ];
  }
  return config;
}

function component(
  type: MetadataComponent['type'],
  name: string,
  filePath: string,
  dependencies: Set<string>
): MetadataComponent {
  return {
    type,
    name,
    filePath,
    dependencies,
    dependents: new Set(),
    priorityBoost: 0,
    dependencyDetails: [...dependencies].map((nodeId) => ({ nodeId, kind: 'hard', source: 'parser' })),
  };
}
