type SourceRange = { start: number; end: number };
type Block = SourceRange & {
  isTypeBody: boolean;
  isSetter: boolean;
  typeName?: string;
  extendsName?: string;
  access?: string;
};
export type ApexVariableBinding = SourceRange & {
  name: string;
  typeName?: string;
  isInheritableField?: boolean;
  inheritedTypeOwner?: string;
};

export function collectApexTypeScopes(
  code: string
): Array<SourceRange & { name: string; parent?: string; access?: string }> {
  return blocks(maskInlineQueries(maskApexStrings(code)))
    .filter((block) => block.typeName !== undefined)
    .map((block) => ({
      start: block.start,
      end: block.end,
      name: block.typeName!,
      parent: block.extendsName,
      access: block.access,
    }));
}

export function maskApexStrings(code: string): string {
  return code.replace(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"/g, (literal) => literal.replace(/[^\n]/g, ' '));
}

/** Inline query text is not Apex declaration syntax; retain offsets for binding scopes. */
export function maskInlineQueries(code: string): string {
  const chars = code.split('');
  const queryStart = /\[\s*(?:SELECT|FIND)\b/gi;
  for (const match of code.matchAll(queryStart)) {
    let depth = 0;
    for (let index = match.index; index < code.length; index++) {
      if (code[index] === '[') depth++;
      if (code[index] === ']') depth--;
      if (chars[index] !== '\n') chars[index] = ' ';
      if (depth === 0) break;
    }
  }
  return chars.join('');
}

function maskDmlStatements(code: string): string {
  // DML operands (including upsert keys and merge's second record) are expressions, not declarations.
  return code.replace(/\b(?:insert|update|upsert|delete|undelete|merge)\s+[^;{}]*;/gi, (statement) =>
    statement.replace(/[^\n]/g, ' ')
  );
}

function ranges(code: string, opening: string, closing: string): SourceRange[] {
  const stack: number[] = [];
  const result: SourceRange[] = [];
  for (let index = 0; index < code.length; index++) {
    if (code[index] === opening) stack.push(index);
    if (code[index] === closing && stack.length) result.push({ start: stack.pop()!, end: index });
  }
  return result.sort((a, b) => b.start - a.start);
}

function blocks(code: string): Block[] {
  return ranges(code, '{', '}').map((range) => {
    const previousDelimiter = Math.max(...[';', '{', '}'].map((token) => code.lastIndexOf(token, range.start - 1)));
    const prefix = code.slice(previousDelimiter + 1, range.start);
    const declaration = prefix.match(/\b(?:class|interface|enum)\s+(\w+)(?:\s+extends\s+([\w.]+))?[^()]*$/i);
    return {
      ...range,
      isTypeBody: declaration !== null,
      isSetter: /\bset\s*$/i.test(prefix),
      typeName: declaration?.[1],
      extendsName: declaration?.[2],
      access: prefix.match(/\b(public|global|private|protected)\b/i)?.[1].toLowerCase(),
    };
  });
}

function bindingScope(
  index: number,
  code: string,
  scopes: Block[],
  parentheses: SourceRange[]
): SourceRange | undefined {
  const container = scopes.find((scope) => scope.start < index && index < scope.end);
  const parameters = parentheses.find((range) => range.start < index && index < range.end);
  if (parameters && parameters.start > (container?.start ?? -1)) {
    const bodyStart = parameters.end + 1 + (code.slice(parameters.end + 1).match(/^\s*/)?.[0].length ?? 0);
    const body = scopes.find((scope) => scope.start === bodyStart);
    // Parameters are visible in their body, never throughout the surrounding class.
    if (body) return body;
    if (/\bfor\s*$/i.test(code.slice(0, parameters.start))) {
      return { start: bodyStart, end: singleStatementEnd(bodyStart, code, scopes, parentheses) };
    }
    return undefined;
  }
  if (!container) return undefined;
  return { start: container.isTypeBody ? container.start : index, end: container.end };
}

/** A foreach body can be one statement, including another foreach, without braces. */
function singleStatementEnd(start: number, code: string, scopes: Block[], parentheses: SourceRange[]): number {
  for (let index = start; index < code.length; index++) {
    if (code[index] === ';') return index + 1;
    const nested = (code[index] === '(' ? parentheses : scopes).find((range) => range.start === index);
    if (!nested) continue;
    if (code[index] === '{') return nested.end + 1;
    index = nested.end;
  }
  return start;
}

function inheritLocalFields(bindings: ApexVariableBinding[], scopes: Block[]): ApexVariableBinding[] {
  const result = [...bindings];
  const classes = scopes.filter((scope) => scope.typeName);
  let remainingPasses = classes.length;
  while (remainingPasses-- > 0) {
    let added = false;
    for (const subclass of classes.filter((scope) => scope.extendsName)) {
      const candidates = classes.filter((candidate) => {
        const owner = classes.find((scope) => scope.start < candidate.start && candidate.end < scope.end);
        return (
          candidate.typeName?.toLowerCase() === subclass.extendsName?.toLowerCase() &&
          (!owner || (owner.start < subclass.start && subclass.end < owner.end))
        );
      });
      if (candidates.length !== 1) continue;
      const parent = candidates[0];
      for (const field of result.filter((binding) => binding.isInheritableField && binding.start === parent.start)) {
        if (result.some((binding) => binding.start === subclass.start && binding.name === field.name)) continue;
        result.push({ ...field, start: subclass.start, end: subclass.end });
        added = true;
      }
    }
    if (!added) break;
  }
  return result;
}

const NON_TYPES = new Set([
  'return',
  'throw',
  'new',
  'class',
  'interface',
  'enum',
  'extends',
  'implements',
  'public',
  'private',
  'protected',
  'global',
  'static',
  'final',
  'transient',
  'instanceof',
  'when',
  'else',
  'break',
  'continue',
  'insert',
  'update',
  'upsert',
  'delete',
  'undelete',
  'merge',
  'on',
]);

/** Follow declarators only at the statement level, never commas inside initializer expressions. */
function additionalDeclarators(
  code: string,
  start: number,
  nestedRanges: SourceRange[]
): Array<{ name: string; index: number }> {
  const result: Array<{ name: string; index: number }> = [];
  for (let index = start; index < code.length; index++) {
    const token = code[index];
    if (';):}'.includes(token)) break;
    if ('([{'.includes(token) || (token === '<' && /\bnew\s+[\w.]+\s*$/.test(code.slice(start, index)))) {
      const nested = nestedRanges.find((range) => range.start === index);
      if (!nested) break;
      index = nested.end;
      continue;
    }
    if (token !== ',') continue;
    const declarator = /^,\s*([A-Za-z]\w*)\s*(?=[=,;])/.exec(code.slice(index));
    if (!declarator) break;
    const nameIndex = index + declarator[0].indexOf(declarator[1]);
    result.push({ name: declarator[1].toLowerCase(), index: nameIndex });
    index = nameIndex + declarator[1].length - 1;
  }
  return result;
}

/** Recognize only declarations with bounded visibility, including fields and array parameters. */
export function collectVariableBindings(code: string): ApexVariableBinding[] {
  const masked = maskDmlStatements(maskInlineQueries(maskApexStrings(code)));
  const scopes = blocks(masked);
  const parentheses = ranges(masked, '(', ')');
  const initializerRanges = [
    ...parentheses,
    ...ranges(masked, '[', ']'),
    ...ranges(masked, '{', '}'),
    ...ranges(masked, '<', '>'),
  ];
  const declarations =
    /\b([A-Za-z]\w*(?:\.[A-Za-z]\w*)*)(?:\s*<[^;{}()]+?>)?(?:\s*\[\s*\])*\s+([A-Za-z]\w*)\s*(?=[=;,:)}{])/g;
  const result: ApexVariableBinding[] = [];
  for (const match of masked.matchAll(declarations)) {
    if (NON_TYPES.has(match[1].toLowerCase())) continue;
    const scope = bindingScope(match.index, masked, scopes, parentheses);
    if (scope) {
      const inheritedTypeOwner = scopes.find(
        (block) => block.isTypeBody && block.start < match.index && match.index < block.end
      )?.extendsName;
      const previousDelimiter = Math.max(...[';', '{', '}'].map((token) => masked.lastIndexOf(token, match.index - 1)));
      const isInheritableField =
        scopes.some((block) => block.isTypeBody && block.start === scope.start) &&
        /\b(?:protected|public|global)\b/i.test(masked.slice(previousDelimiter + 1, match.index));
      result.push({
        ...scope,
        name: match[2].toLowerCase(),
        typeName: match[1],
        isInheritableField,
        ...(inheritedTypeOwner ? { inheritedTypeOwner } : {}),
      });
      for (const declarator of additionalDeclarators(masked, match.index + match[0].length, initializerRanges)) {
        const declaredScope = bindingScope(declarator.index, masked, scopes, parentheses);
        if (declaredScope) {
          result.push({
            ...declaredScope,
            name: declarator.name,
            typeName: match[1],
            isInheritableField,
            ...(inheritedTypeOwner ? { inheritedTypeOwner } : {}),
          });
        }
      }
    }
  }
  for (const scope of scopes.filter((block) => block.isSetter)) {
    result.push({ ...scope, name: 'value' });
  }
  return inheritLocalFields(result, scopes);
}

export function hasVisibleBinding(bindings: ApexVariableBinding[], name: string, index: number): boolean {
  return bindings.some(
    (binding) => binding.name === name.toLowerCase() && binding.start <= index && index < binding.end
  );
}
