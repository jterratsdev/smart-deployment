import { writeFile } from 'node:fs/promises';
import {
  buildMetadataCapabilityCatalog,
  renderMetadataCapabilitySupport,
} from '../lib/analysis/metadata-capability-catalog.js';

const catalog = buildMetadataCapabilityCatalog();
await writeFile(
  new URL('../docs/metadata-capability-support.md', import.meta.url),
  renderMetadataCapabilitySupport(catalog)
);
await writeFile(
  new URL('../docs/metadata-capability-catalog.json', import.meta.url),
  `${JSON.stringify(catalog, null, 2)}\n`
);
