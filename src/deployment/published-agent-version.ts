export function findPublishedVersion(stdout: string): string | undefined {
  const parsed = parseJson(stdout);
  if (!parsed) {
    return undefined;
  }

  return findVersionValue(parsed);
}

function parseJson(stdout: string): unknown {
  try {
    return JSON.parse(stdout);
  } catch {
    const jsonMatch = stdout.match(/\{[\s\S]*\}/u);
    if (!jsonMatch) {
      return undefined;
    }

    try {
      return JSON.parse(jsonMatch[0]);
    } catch {
      return undefined;
    }
  }
}

function findVersionValue(value: unknown): string | undefined {
  if (!value || typeof value !== 'object') {
    return undefined;
  }

  const record = value as Record<string, unknown>;
  for (const key of ['version', 'versionNumber', 'publishedVersion', 'agentVersion']) {
    const candidate = record[key];
    if (typeof candidate === 'number' || typeof candidate === 'string') {
      return String(candidate);
    }
  }

  for (const nested of Object.values(record)) {
    const found = findVersionValue(nested);
    if (found) {
      return found;
    }
  }

  return undefined;
}
