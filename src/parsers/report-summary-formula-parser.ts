/** Extract dependencies only from fully recognized arithmetic summary expressions. */
export function parseReportSummaryFormula(expression: string): string[] | undefined {
  const tokens = expression.match(/[A-Za-z_][\w.$]*:SUM|RowCount|\d+(?:\.\d+)?|[()+\-*/]|\S/g) ?? [];
  const fields = new Set<string>();
  let expectsOperand = true;
  let hasUnary = false;
  let depth = 0;
  for (const token of tokens) {
    if (expectsOperand) {
      if ((token === '+' || token === '-') && !hasUnary) {
        hasUnary = true;
        continue;
      }
      if (token === '(') {
        depth++;
        hasUnary = false;
        continue;
      }
      const field = /^([A-Za-z_][\w.$]*):SUM$/.exec(token)?.[1];
      if (!field && token !== 'RowCount' && !/^\d+(?:\.\d+)?$/.test(token)) return undefined;
      if (field) fields.add(field);
      expectsOperand = false;
      hasUnary = false;
    } else if (token === ')' && depth > 0) {
      depth--;
    } else if (['+', '-', '*', '/'].includes(token)) {
      expectsOperand = true;
    } else {
      return undefined;
    }
  }
  return expectsOperand || depth !== 0 ? undefined : [...fields];
}
