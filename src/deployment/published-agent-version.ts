export function findPublishedVersion(stdout: string): string | undefined {
  const parsed = parseJson(stdout);
  if (!parsed) {
    return undefined;
  }

  return findVersionValue(parsed);
}

/** A persisted receipt must not choose arbitrarily between conflicting version fields. */
export function findConfirmedPublishedVersion(stdout: string): string | undefined {
  const parsed = parseJson(stdout);
  if (!parsed || typeof parsed !== 'object') return undefined;
  const envelope = parsed as Record<string, unknown>;
  if ('status' in envelope && envelope.status !== 0) return undefined;
  const candidates = collectVersionValues(parsed);
  if (candidates.length === 0 || candidates.some((value) => !/^[1-9]\d*$/u.test(value))) return undefined;
  const versions = new Set(candidates);
  return versions.size === 1 ? candidates[0] : undefined;
}

function collectVersionValues(value: unknown): string[] {
  if (!value || typeof value !== 'object') return [];
  const keys = new Set(['version', 'versionNumber', 'publishedVersion', 'agentVersion']);
  return Object.entries(value).flatMap(([key, candidate]) => {
    if (keys.has(key))
      return [typeof candidate === 'string' || typeof candidate === 'number' ? String(candidate) : 'invalid'];
    return collectVersionValues(candidate);
  });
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
