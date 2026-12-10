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

export function supportsNativeDigitalContent(descriptorJson: string, contentJson: string): boolean {
  const descriptor = object(JSON.parse(descriptorJson));
  const root = object(JSON.parse(contentJson));
  if (!descriptor || !root || !['sfdc_cms__view', 'sfdc_cms__themeLayout'].includes(String(root.type))) return false;
  if (
    Object.keys(descriptor).some((key) => !['apiName', 'type', 'path', 'parent'].includes(key)) ||
    (descriptor.parent !== undefined && descriptor.parent !== '')
  )
    return false;
  if (Object.keys(root).some((key) => !['type', 'title', 'urlName', 'contentBody'].includes(key))) return false;
  const body = object(root.contentBody);
  const keys =
    root.type === 'sfdc_cms__view' ? ['component', 'dataProviders', 'themeLayoutType', 'viewType'] : ['component'];
  if (!body || Object.keys(body).some((key) => !keys.includes(key))) return false;
  if (body.dataProviders !== undefined && (!Array.isArray(body.dataProviders) || body.dataProviders.length !== 0))
    return false;
  return supportedNode(body.component);
}

function supportedNode(value: unknown): boolean {
  const node = object(value);
  if (!node || !['component', 'region'].includes(String(node.type))) return false;
  if (
    Object.keys(node).some(
      (key) => !['type', 'id', 'definition', 'attributes', 'children', 'name', 'title'].includes(key)
    )
  )
    return false;
  return node.children === undefined || (Array.isArray(node.children) && node.children.every(supportedNode));
}
