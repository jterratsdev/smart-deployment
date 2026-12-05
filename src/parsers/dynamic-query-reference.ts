export type DynamicQueryReferenceOrigin = 'apex-string' | 'apex-constant' | 'custom-metadata-value';

export type DynamicQueryReferenceConfidence = 'high' | 'medium' | 'low';

export type DynamicQueryReferenceSource = {
  recordName?: string;
  fieldName?: string;
};

export type DynamicQueryReference = {
  api?: 'tooling';
  objectName?: string;
  fieldNames: string[];
  rawQuery: string;
  confidence: DynamicQueryReferenceConfidence;
  origin: DynamicQueryReferenceOrigin;
  source?: DynamicQueryReferenceSource;
};

export function parseSoqlReference(
  rawValue: string,
  origin: DynamicQueryReferenceOrigin,
  source?: DynamicQueryReferenceSource
): DynamicQueryReference | null {
  const query = normalizeQueryWhitespace(rawValue);
  if (!/\bselect\b/i.test(query) || !/\bfrom\b/i.test(query)) {
    return null;
  }

  const rootQuery = maskNestedExpressions(query);
  const soql = /\bselect\b(.*?)\bfrom\s+([a-zA-Z][a-zA-Z0-9_]*)/i.exec(rootQuery);
  if (!soql) {
    return withOptionalSource(
      {
        rawQuery: query,
        fieldNames: [],
        confidence: 'low',
        origin,
      },
      source
    );
  }

  const selectStart = soql.index + 'select'.length;
  const selectClause = query.slice(selectStart, selectStart + soql[1].length);
  const fieldNames = extractFieldNames(selectClause);
  const hasUnsupportedSelection = splitRootFields(selectClause).some((candidate) => {
    const fieldName = candidate.trim();
    return !isSimpleFieldReference(fieldName) && !/^id$/i.test(fieldName);
  });

  return withOptionalSource(
    {
      objectName: soql[2],
      fieldNames,
      rawQuery: query,
      confidence: fieldNames.length > 0 && !hasUnsupportedSelection ? 'high' : 'low',
      origin,
    },
    source
  );
}

export function buildFieldListReference(
  objectName: string | undefined,
  rawFieldList: string,
  origin: DynamicQueryReferenceOrigin,
  source?: DynamicQueryReferenceSource
): DynamicQueryReference | null {
  const fieldNames = extractFieldNames(rawFieldList);
  if (fieldNames.length === 0) {
    return null;
  }

  return withOptionalSource(
    {
      objectName,
      fieldNames,
      rawQuery: normalizeQueryWhitespace(rawFieldList),
      confidence: objectName ? 'medium' : 'low',
      origin,
    },
    source
  );
}

function withOptionalSource(
  reference: Omit<DynamicQueryReference, 'source'>,
  source?: DynamicQueryReferenceSource
): DynamicQueryReference {
  if (!source) {
    return reference;
  }

  return {
    ...reference,
    source,
  };
}

function extractFieldNames(selectClause: string): string[] {
  const fields: string[] = [];
  const seen = new Set<string>();

  for (const candidate of splitRootFields(selectClause)) {
    const fieldName = candidate.trim();
    if (!isSimpleFieldReference(fieldName) || seen.has(fieldName)) {
      continue;
    }

    seen.add(fieldName);
    fields.push(fieldName);
  }

  return fields;
}

function isSimpleFieldReference(fieldName: string): boolean {
  return !/^id$/i.test(fieldName) && /^[a-zA-Z][a-zA-Z0-9_]*(?:__c)?$/.test(fieldName);
}

function normalizeQueryWhitespace(query: string): string {
  return query.replace(/\s+/g, ' ').trim();
}

// Preserve offsets while hiding nested scopes and literals from root-level matching.
function maskNestedExpressions(query: string): string {
  let depth = 0;
  return query.replace(/'(?:\\.|[^'\\])*'|[()]|[^'()]+|'/g, (token) => {
    if (token === '(') {
      depth += 1;
      return ' ';
    }
    if (token === ')') {
      depth = Math.max(0, depth - 1);
      return ' ';
    }
    return depth > 0 || token.startsWith("'") ? ' '.repeat(token.length) : token;
  });
}

function splitRootFields(selectClause: string): string[] {
  const masked = maskNestedExpressions(selectClause);
  const fields: string[] = [];
  let start = 0;
  for (let index = 0; index < masked.length; index += 1) {
    if (masked[index] === ',') {
      fields.push(selectClause.slice(start, index));
      start = index + 1;
    }
  }
  fields.push(selectClause.slice(start));
  return fields;
}
