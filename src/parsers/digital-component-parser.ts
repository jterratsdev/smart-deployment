type JsonObject = { [key: string]: unknown };

function object(value: unknown): JsonObject | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as JsonObject) : undefined;
}

/** Extract structural LWC references only; attributes and configuration still require validation. */
export function parseDigitalComponentDefinitions(json: string): string[] {
  const root = object(JSON.parse(json));
  if (!root || !['sfdc_cms__view', 'sfdc_cms__themeLayout'].includes(String(root.type))) return [];
  const body = object(root.contentBody);
  if (body?.component === undefined) return [];
  const definitions = new Set<string>();
  collect(body.component, definitions);
  return [...definitions];
}

function collect(value: unknown, definitions: Set<string>): void {
  const node = object(value);
  if (!node || !['component', 'region', 'mutationComponent'].includes(String(node.type)))
    throw new Error('Invalid Digital Experience component tree node');
  if (node.type !== 'region') {
    if (typeof node.definition !== 'string' || !/^[A-Za-z]\w*:[A-Za-z]\w*$/.test(node.definition))
      throw new Error('Invalid Digital Experience component definition');
    definitions.add(node.definition);
  }
  if (node.children !== undefined) {
    if (!Array.isArray(node.children)) throw new Error('Digital Experience component children must be an array');
    for (const child of node.children) collect(child, definitions);
  }
}
