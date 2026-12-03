export type AuraDependencyDeclaration = { resource: string; types: string[] };

/** Preserve unsupported declarations for binding and validation outside the parser. */
export function extractAuraDependencyDeclarations(markup: string): AuraDependencyDeclaration[] {
  const source = markup.replace(/<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)/g, '');
  const tags = /<aura:dependency(?=[\s/>])((?:"[^"]*"|'[^']*'|[^'">])*)>/g;
  return [...source.matchAll(tags)].map((tag) => {
    const attributes = new Map<string, string>();
    const pattern = /([A-Za-z_][\w:.-]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|[^\s>]+))?/g;
    for (const attribute of tag[1].matchAll(pattern)) {
      // Missing or unquoted values remain unresolved rather than acquiring a default.
      attributes.set(attribute[1], attribute[2] ?? attribute[3] ?? '');
    }
    return {
      resource: attributes.get('resource') ?? '',
      types: attributes.has('type')
        ? attributes
            .get('type')!
            .split(',')
            .map((type) => type.trim())
        : ['COMPONENT'],
    };
  });
}
