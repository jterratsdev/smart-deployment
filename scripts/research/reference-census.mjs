import { writeFile } from 'node:fs/promises';
import { ProjectAnalysisService } from '../../lib/analysis/project-analysis-service.js';

// Build first. Usage: node scripts/research/reference-census.mjs SOURCE_PATH OUTPUT_JSON
const [sourcePath, outputPath] = process.argv.slice(2);
if (!sourcePath || !outputPath) throw new Error('Expected source path and output JSON path');
const analysis = await new ProjectAnalysisService().buildAnalysis({ sourcePath });
const { graph, components } = analysis.scanResult.dependencyResult;
const references = new Map();
for (const [consumer, dependencies] of graph) {
  for (const reference of dependencies) {
    if (graph.has(reference)) continue;
    if (!references.has(reference)) references.set(reference, []);
    references.get(reference).push(consumer);
  }
}
const unresolved = [...references].map(([reference, consumers]) => ({ reference, consumers }));
await writeFile(
  outputPath,
  JSON.stringify(
    {
      sourcePath,
      scannedComponents: components.size,
      scannedTypes: [...new Set([...components.values()].map((c) => c.type))].sort(),
      distinctUnresolvedReferences: references.size,
      unresolvedConsumerEdges: unresolved.reduce((total, entry) => total + entry.consumers.length, 0),
      componentsWithDirectUnresolvedReferences: new Set(unresolved.flatMap((entry) => entry.consumers)).size,
      unplacedComponents: analysis.waveResult.unplacedComponents,
      errors: analysis.scanResult.errors,
      unresolved,
    },
    null,
    2
  )
);
