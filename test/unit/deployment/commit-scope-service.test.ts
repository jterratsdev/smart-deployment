import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { expect } from 'chai';
import { afterEach, describe, it } from 'mocha';
import {
  CommitScopeService,
  type CommitScopeGitChange,
  type CommitScopeGitChangeProvider,
} from '../../../src/deployment/commit-scope-service.js';
import type { ScanResult } from '../../../src/services/metadata-scanner-service.js';
import type { DependencyAnalysisResult } from '../../../src/types/dependency.js';
import type { MetadataComponent, MetadataType } from '../../../src/types/metadata.js';

describe('CommitScopeService', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    await Promise.all(tempDirs.map(async (directory) => rm(directory, { recursive: true, force: true })));
    tempDirs.length = 0;
  });

  it('keeps changed components and required dependencies while excluding unrelated trunk metadata', async () => {
    const scanResult = createScanResult({
      components: [
        component('ApexClass', 'Base', 'force-app/main/default/classes/Base.cls'),
        component('ApexClass', 'Service', 'force-app/main/default/classes/Service.cls', ['ApexClass:Base']),
        component('ApexClass', 'FutureWork', 'force-app/main/default/classes/FutureWork.cls'),
      ],
      edges: [['ApexClass:Service', 'ApexClass:Base']],
    });
    const service = createService([
      { commit: 'abc123', status: 'changed', path: 'force-app/main/default/classes/Service.cls' },
    ]);

    const result = await service.apply(scanResult, { commits: ['abc123'] });

    expect(result.summary.changedComponents).to.deep.equal(['ApexClass:Service']);
    expect(result.summary.dependencyComponents).to.deep.equal(['ApexClass:Base']);
    expect(result.summary.includedComponents).to.deep.equal(['ApexClass:Base', 'ApexClass:Service']);
    expect(result.summary.ignoredComponents).to.deep.equal(['ApexClass:FutureWork']);
    expect(result.scanResult.components.map((item) => item.type + ':' + item.name).sort()).to.deep.equal([
      'ApexClass:Base',
      'ApexClass:Service',
    ]);
    expect([...result.scanResult.dependencyResult.graph.get('ApexClass:Service')!]).to.deep.equal(['ApexClass:Base']);
  });

  it('reads commits from story manifests and ignores deleted metadata that is no longer in the scan', async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'commit-scope-manifest-'));
    tempDirs.push(projectRoot);
    await mkdir(path.join(projectRoot, 'manifests'), { recursive: true });
    await writeFile(
      path.join(projectRoot, 'manifests/scope.json'),
      JSON.stringify({ stories: [{ id: 'US-10', commits: ['story-sha'] }] }),
      'utf8'
    );
    const scanResult = createScanResult({
      projectRoot,
      components: [component('ApexClass', 'Service', 'force-app/main/default/classes/Service.cls')],
      edges: [],
    });
    const service = createService([
      { commit: 'story-sha', status: 'deleted', path: 'force-app/main/default/classes/Old.cls' },
      { commit: 'story-sha', status: 'changed', path: 'force-app/main/default/classes/Service.cls' },
    ]);

    const result = await service.apply(scanResult, { manifestPath: 'manifests/scope.json' });

    expect(result.summary.commits).to.deep.equal(['story-sha']);
    expect(result.summary.changedComponents).to.deep.equal(['ApexClass:Service']);
    expect(result.summary.includedComponents).to.deep.equal(['ApexClass:Service']);
  });

  it('explains the JSON contract when given a package.xml', async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'xml-scope-'));
    tempDirs.push(projectRoot);
    await writeFile(path.join(projectRoot, 'package.xml'), '<Package><version>67.0</version></Package>');
    let failure: unknown;
    try {
      await createService([]).apply(createScanResult({ projectRoot, components: [], edges: [] }), {
        manifestPath: 'package.xml',
      });
    } catch (error) {
      failure = error;
    }
    expect(failure).to.be.instanceOf(Error);
    expect((failure as Error).message).to.include('--scope-manifest requires a JSON');
    expect((failure as Error).message).to.include('sf project deploy start --manifest');
    expect((failure as Error).message).not.to.include(projectRoot);
  });

  it('writes a deterministic story scope manifest from commits', async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'commit-scope-output-'));
    tempDirs.push(projectRoot);
    const outputPath = path.join(projectRoot, 'manifests/story-scope.generated.json');
    const scanResult = createScanResult({
      projectRoot,
      components: [
        component('ApexClass', 'Base', 'force-app/main/default/classes/Base.cls'),
        component('ApexClass', 'Service', 'force-app/main/default/classes/Service.cls', ['ApexClass:Base']),
        component('ApexClass', 'FutureWork', 'force-app/main/default/classes/FutureWork.cls'),
      ],
      edges: [['ApexClass:Service', 'ApexClass:Base']],
    });
    const service = createService([
      { commit: 'abc123', status: 'changed', path: 'force-app/main/default/classes/Service.cls' },
    ]);

    const result = await service.apply(scanResult, {
      commits: ['abc123'],
      outputManifestPath: 'manifests/story-scope.generated.json',
    });
    const expectedManifest = `${JSON.stringify(
      {
        schemaVersion: 1,
        commits: ['abc123'],
        changes: [{ commit: 'abc123', status: 'changed', path: 'force-app/main/default/classes/Service.cls' }],
        scope: {
          changedComponents: ['ApexClass:Service'],
          dependencyComponents: ['ApexClass:Base'],
          explicitComponents: [],
          includedComponents: ['ApexClass:Base', 'ApexClass:Service'],
          ignoredComponents: ['ApexClass:FutureWork'],
        },
      },
      null,
      2
    )}\n`;

    expect(result.summary.manifestPath).to.equal('manifests/story-scope.generated.json');
    const manifestText = readFileSync(outputPath, 'utf8');
    expect(manifestText).to.equal(expectedManifest);
  });

  it('loads generated manifest scope as the CI release contract without querying git changes', async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'commit-scope-load-'));
    tempDirs.push(projectRoot);
    await mkdir(path.join(projectRoot, 'manifests'), { recursive: true });
    await writeFile(
      path.join(projectRoot, 'manifests/story-scope.generated.json'),
      JSON.stringify({
        schemaVersion: 1,
        commits: ['abc123'],
        scope: {
          changedComponents: ['ApexClass:Service'],
          dependencyComponents: ['ApexClass:Base'],
          explicitComponents: [],
          includedComponents: ['ApexClass:Base', 'ApexClass:Service'],
          ignoredComponents: ['ApexClass:FutureWork'],
        },
      }),
      'utf8'
    );
    const scanResult = createScanResult({
      projectRoot,
      components: [
        component('ApexClass', 'Base', 'force-app/main/default/classes/Base.cls'),
        component('ApexClass', 'Service', 'force-app/main/default/classes/Service.cls', ['ApexClass:Base']),
        component('ApexClass', 'FutureWork', 'force-app/main/default/classes/FutureWork.cls'),
      ],
      edges: [['ApexClass:Service', 'ApexClass:Base']],
    });
    const service = createService([
      { commit: 'wrong-commit', status: 'changed', path: 'force-app/main/default/classes/FutureWork.cls' },
    ]);

    const result = await service.apply(scanResult, { manifestPath: 'manifests/story-scope.generated.json' });

    expect(result.summary.commits).to.deep.equal(['abc123']);
    expect(result.summary.changedComponents).to.deep.equal(['ApexClass:Service']);
    expect(result.summary.includedComponents).to.deep.equal(['ApexClass:Base', 'ApexClass:Service']);
    expect(result.summary.ignoredComponents).to.deep.equal(['ApexClass:FutureWork']);
    expect(result.scanResult.components.map((item) => item.type + ':' + item.name).sort()).to.deep.equal([
      'ApexClass:Base',
      'ApexClass:Service',
    ]);
  });

  it('keeps explicitly included story manifest components inside the scope boundary', async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'commit-scope-explicit-'));
    tempDirs.push(projectRoot);
    await mkdir(path.join(projectRoot, 'manifests'), { recursive: true });
    await writeFile(
      path.join(projectRoot, 'manifests/scope.json'),
      JSON.stringify({
        stories: [{ id: 'US-10', commits: ['story-sha'], includeComponents: ['ApexClass:FutureWork'] }],
      }),
      'utf8'
    );
    const scanResult = createScanResult({
      projectRoot,
      components: [
        component('ApexClass', 'Service', 'force-app/main/default/classes/Service.cls'),
        component('ApexClass', 'FutureWork', 'force-app/main/default/classes/FutureWork.cls'),
      ],
      edges: [],
    });
    const service = createService([
      { commit: 'story-sha', status: 'changed', path: 'force-app/main/default/classes/Service.cls' },
    ]);

    const result = await service.apply(scanResult, { manifestPath: 'manifests/scope.json' });

    expect(result.summary.changedComponents).to.deep.equal(['ApexClass:Service']);
    expect(result.summary.explicitComponents).to.deep.equal(['ApexClass:FutureWork']);
    expect(result.summary.includedComponents).to.deep.equal(['ApexClass:FutureWork', 'ApexClass:Service']);
    expect(result.summary.ignoredComponents).to.deep.equal([]);
  });

  for (const commits of [[], ['abc123']]) {
    it(`keeps an explicitly empty boundary enabled with ${commits.length} commits`, async () => {
      const projectRoot = await mkdtemp(path.join(tmpdir(), 'empty-scope-'));
      tempDirs.push(projectRoot);
      await writeFile(
        path.join(projectRoot, 'scope.json'),
        JSON.stringify({ commits, scope: { includedComponents: [] } })
      );
      const scan = createScanResult({
        projectRoot,
        components: [component('ApexClass', 'A', 'classes/A.cls')],
        edges: [],
      });
      const service = new CommitScopeService({
        gitChangeProvider: {
          listCommitChanges: async () => {
            throw new Error('git must not run');
          },
        },
      });
      const result = await service.apply(scan, { manifestPath: 'scope.json' });
      expect(result.summary.enabled).to.equal(true);
      expect(result.summary.includedComponents).to.deep.equal([]);
      expect(result.scanResult.components).to.deep.equal([]);
      expect(result.scanResult.dependencyResult.graph.size).to.equal(0);
    });
  }

  const invalidManifests = [
    { scope: { includedComponents: ['ApexClass:A'], changedComponents: ['ApexClass:B'] } },
    { scope: { includedComponents: ['ApexClass:A'], dependencyComponents: ['ApexClass:B'] } },
    { scope: { includedComponents: ['ApexClass:A'], explicitComponents: ['ApexClass:B'] } },
    { scope: { includedComponents: ['ApexClass:A'], ignoredComponents: ['ApexClass:A'] } },
    { scope: { includedComponents: ['ApexClass:A'] }, includeComponents: ['ApexClass:B'] },
    { scope: { includedComponents: ['ApexClass:A'] }, stories: [{ includeComponents: ['ApexClass:B'] }] },
    { scope: { includedComponents: ['ApexClass:Missing'] } },
    { scope: { includedComponents: ['ApexClass:'] } },
    { scope: { includedComponents: ['NotAnId'] } },
    { scope: { includedComponents: null } },
    { scope: { includedComponents: 'ApexClass:A' } },
    { scope: { changedComponents: ['ApexClass:A'] }, commits: ['abc123'] },
    { scope: { changedComponents: [] }, commits: ['abc123'] },
    { includeComponents: ['ApexClass:Missing'] },
  ];
  for (const manifest of invalidManifests) {
    it(`rejects invalid or contradictory scope ${JSON.stringify(manifest)}`, async () => {
      const projectRoot = await mkdtemp(path.join(tmpdir(), 'invalid-scope-'));
      tempDirs.push(projectRoot);
      await writeFile(path.join(projectRoot, 'scope.json'), JSON.stringify(manifest));
      const scan = createScanResult({
        projectRoot,
        components: [component('ApexClass', 'A', 'classes/A.cls'), component('ApexClass', 'B', 'classes/B.cls')],
        edges: [],
      });
      let failure: unknown;
      try {
        await createService([]).apply(scan, { manifestPath: 'scope.json' });
      } catch (error) {
        failure = error;
      }
      expect(failure).to.be.instanceOf(Error);
      expect((failure as Error).message).to.match(/Commit scope manifest:/);
    });
  }

  it('preserves excluded dependency evidence without carrying a stale execution projection', async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), 'boundary-refs-'));
    tempDirs.push(projectRoot);
    await writeFile(
      path.join(projectRoot, 'scope.json'),
      JSON.stringify({ scope: { includedComponents: ['ApexClass:A'] } })
    );
    const source = component('ApexClass', 'A', 'classes/A.cls', ['ApexClass:B']);
    source.optionalDependencies = new Set(['ApexClass:Optional']);
    source.dependencyDetails![0].executionConstraint = 'same-transaction-allowed';
    source.dependents.add('ApexClass:B');
    const scan = createScanResult({
      projectRoot,
      components: [source, component('ApexClass', 'B', 'classes/B.cls')],
      edges: [['ApexClass:A', 'ApexClass:B']],
    });
    scan.dependencyResult.executionGraph = new Map([['ApexClass:A', new Set()]]);
    const result = await createService([]).apply(scan, { manifestPath: 'scope.json' });
    expect(result.summary.includedComponents).to.deep.equal(['ApexClass:A']);
    expect(result.scanResult.components.map((item) => item.name)).to.deep.equal(['A']);
    expect([...result.scanResult.components[0].dependencies]).to.deep.equal(['ApexClass:B']);
    expect([...result.scanResult.components[0].optionalDependencies!]).to.deep.equal(['ApexClass:Optional']);
    expect(result.scanResult.components[0].dependencyDetails).to.deep.equal(source.dependencyDetails);
    expect(result.scanResult.components[0].dependents.size).to.equal(0);
    expect(result.scanResult.dependencyResult.graph.get('ApexClass:A')!.has('ApexClass:B')).to.equal(true);
    expect(
      result.scanResult.dependencyResult.edges.find((edge) => edge.to === 'ApexClass:B')?.executionConstraint
    ).to.equal('same-transaction-allowed');
    expect(result.scanResult.dependencyResult.executionGraph).to.equal(undefined);
    expect(result.scanResult.dependencyResult.referenceResolutions).to.equal(undefined);
    expect(source.dependents.has('ApexClass:B')).to.equal(true);
  });

  it('matches bundle changes from files inside the bundle directory', async () => {
    const scanResult = createScanResult({
      components: [
        component('LightningComponentBundle', 'accountPanel', 'force-app/main/default/lwc/accountPanel'),
        component('LightningComponentBundle', 'futurePanel', 'force-app/main/default/lwc/futurePanel'),
      ],
      edges: [],
    });
    const service = createService([
      { commit: 'abc123', status: 'changed', path: 'force-app/main/default/lwc/accountPanel/accountPanel.js' },
    ]);

    const result = await service.apply(scanResult, { commits: ['abc123'] });

    expect(result.summary.includedComponents).to.deep.equal(['LightningComponentBundle:accountPanel']);
    expect(result.summary.ignoredComponents).to.deep.equal(['LightningComponentBundle:futurePanel']);
  });
});

function createService(changes: CommitScopeGitChange[]): CommitScopeService {
  const gitChangeProvider: CommitScopeGitChangeProvider = {
    listCommitChanges: async () => changes,
  };

  return new CommitScopeService({ gitChangeProvider });
}

function createScanResult(options: {
  projectRoot?: string;
  components: MetadataComponent[];
  edges: Array<[string, string]>;
}): ScanResult {
  const projectRoot = options.projectRoot ?? '/repo';
  const components = options.components.map((item) => ({
    ...item,
    filePath: path.isAbsolute(item.filePath) ? item.filePath : path.join(projectRoot, item.filePath),
  }));

  return {
    projectRoot,
    apiVersion: '61.0',
    components,
    dependencyResult: createDependencyResult(components, options.edges),
    executionTime: 1,
    errors: [],
    warnings: [],
  };
}

function createDependencyResult(
  components: MetadataComponent[],
  edges: Array<[string, string]>
): DependencyAnalysisResult {
  const componentMap = new Map(components.map((item) => [item.type + ':' + item.name, item]));
  const graph = new Map<string, Set<string>>();
  const reverseGraph = new Map<string, Set<string>>();

  for (const nodeId of componentMap.keys()) {
    graph.set(nodeId, new Set());
    reverseGraph.set(nodeId, new Set());
  }

  for (const [from, to] of edges) {
    graph.set(from, graph.get(from) ?? new Set());
    graph.get(from)!.add(to);
    reverseGraph.set(to, reverseGraph.get(to) ?? new Set());
    reverseGraph.get(to)!.add(from);
  }

  return {
    components: componentMap,
    graph,
    reverseGraph,
    edges: edges.map(([from, to]) => ({ from, to, type: 'hard' as const, source: 'parser' as const })),
    circularDependencies: [],
    isolatedComponents: [],
    stats: {
      totalComponents: components.length,
      totalDependencies: edges.length,
      componentsByType: {},
      maxDepth: 0,
      mostDepended: { nodeId: '', count: 0 },
      mostDependencies: { nodeId: '', count: 0 },
    },
  };
}

function component(type: MetadataType, name: string, filePath: string, dependencies: string[] = []): MetadataComponent {
  return {
    type,
    name,
    filePath,
    dependencies: new Set(dependencies),
    dependencyDetails: dependencies.map((nodeId) => ({ nodeId, kind: 'hard' as const, source: 'parser' as const })),
    dependents: new Set(),
    priorityBoost: 0,
  };
}
