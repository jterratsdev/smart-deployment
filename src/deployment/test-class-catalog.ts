import type { ApexClass, MetadataComponent } from '../types/metadata.js';

export type TestClassCatalogEntry = {
  name: string;
  dependencies: ReadonlySet<string>;
  testFor: readonly string[];
};

export function buildTestClassCatalog(components: readonly MetadataComponent[]): TestClassCatalogEntry[] {
  return components
    .filter((component) => component.type === 'ApexClass' && isTestComponent(component))
    .map((component) => ({
      name: component.name,
      dependencies: component.dependencies,
      testFor: (component as Partial<ApexClass>).testFor ?? [],
    }));
}

/** Explicit parser facts override legacy name-only catalog entries. */
function isTestComponent(component: MetadataComponent): boolean {
  const isTest = (component as Partial<ApexClass>).isTest;
  return isTest ?? /(?:^test|tests?$|_test$)/i.test(component.name);
}

export function resolveRelatedTests(options: {
  targets: readonly string[];
  explicitTests: readonly string[];
  catalog: readonly TestClassCatalogEntry[];
  knownTests: readonly string[];
  dependencies: ReadonlyMap<string, ReadonlySet<string>>;
  testClassPattern?: string;
}): string[] {
  const selected = new Set(options.explicitTests);
  for (const target of options.targets) {
    const annotated = options.catalog.filter((test) => test.testFor.includes(target));
    const handlerDependencies = target.startsWith('ApexTrigger:')
      ? [...(options.dependencies.get(target) ?? [])].filter((dependency) => dependency.startsWith('ApexClass:'))
      : [];
    const relatedTargets = [target, ...handlerDependencies];
    const referenced = options.catalog.filter((test) =>
      relatedTargets.some((dependency) => test.dependencies.has(dependency))
    );
    const structured = annotated.length > 0 ? annotated : referenced;
    const name = target.slice(target.indexOf(':') + 1);
    const matches =
      structured.length > 0
        ? structured.map((test) => test.name)
        : options.knownTests.filter((test) => matchesTestName(name, test, options.testClassPattern));
    // A partially covered wave must not run an incomplete specified-test selection.
    if (matches.length === 0) return [];
    for (const test of matches) selected.add(test);
  }
  return [...selected];
}

function matchesTestName(name: string, test: string, pattern?: string): boolean {
  if (pattern) return pattern.replaceAll('{name}', name).toLowerCase() === test.toLowerCase();
  const normalized = name.replace(/_/g, '').toLowerCase();
  return [`test${normalized}`, `${normalized}test`, `${normalized}tests`].includes(
    test.replace(/_/g, '').toLowerCase()
  );
}
