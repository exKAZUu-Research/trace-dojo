import type { Node } from '@willbooster/web-tree-sitter';

import type { ExecutionBudget } from '../interpreter/limits';
import type { Expr } from './ast';
import { isComment } from './convertSyntax';
import type { ExpansionRows } from './macroExpansions';
import type { MacroNames } from './macroNames';
import { isStringLiteral, tokensOf } from './macroRules';
import { chargeTokens, spacedBeforeParen, writtenText } from './macroStringify';

export function stringifyInput(
  tree: Node | undefined,
  names: MacroNames,
  expansion: ExpansionRows | undefined,
  budget?: ExecutionBudget
): string {
  if (!tree) return '';
  if (!expansion) return tokenText(tree.children.slice(1, -1), names);
  const tokens = tokensOf(tree, (node) => expansion.exactOrigin(node));
  chargeTokens(tokens, budget);
  return writtenText(tokens, names);
}

/**
 * The text `stringify!` gives tokens: with one space where spaces or newlines separate them and `joinsAfter` keeps
 * it; `spacedOperators` prints an expression as `assert!`'s message does, a binary operator between single spaces.
 */
// code-gauge-allow functionCognitiveComplexity -- One walk over the tokens skips comments and expr variables' marks.
export function tokenText(tokens: Node[], names: MacroNames, rows?: ExpansionRows, spacedOperators = false): string {
  let text = '';
  let end: number | undefined;
  let previous = '';
  const visit = (token: Node): void => {
    if (isComment(token)) return;
    // An `expr` variable's marked parentheses do not show (`assert!($e)` says `x == 6`).
    const fragment = fragmentInner(token, rows);
    if (fragment) return visit(fragment);
    if (token.childCount > 0 && !token.type.endsWith('_literal')) {
      for (const child of token.children) visit(child);
      return;
    }
    // `assert!` prints its condition as rustc's pretty printer does: a binary operator between single spaces.
    const operator =
      spacedOperators &&
      token.parent?.type === 'binary_expression' &&
      token.parent.childForFieldName('operator')?.id === token.id;
    const spaced = (end !== undefined && token.startIndex > end) || (operator && end !== undefined);
    if (spaced && joinsAfter(previous, token.text, spacedOperators)) text += ' ';
    text += token.type === 'identifier' ? names.written(token.text) : token.text;
    if (operator) text += ' ';
    end = operator ? Number.POSITIVE_INFINITY : token.endIndex;
    previous = operator ? ' ' : token.text;
  };
  for (const token of tokens) visit(token);
  return text;
}

/**
 * Whether rustc keeps a space between two tokens: never inside brackets or an empty brace group, around `.`, or before
 * `,` and `;`. Its token printing (`stringify!`) keeps the source's space before `[` and before the `(` of a keyword;
 * its expression printing (`assert!`'s message) drops it before a call's `(` and an index's `[`.
 */
function joinsAfter(previous: string, next: string, expression: boolean): boolean {
  if ([' ', '(', '[', '.'].includes(previous)) return false;
  if ([',', ';', ')', ']', '.'].includes(next) || (previous === '{' && next === '}')) return false;
  if (!expression) return next !== '(' || spacedBeforeParen(previous);
  if (next === '(' || next === '[') return !/[\p{XID_Continue})\]]$/u.test(previous);
  return true;
}

/**
 * A string literal or macro call that a macro's `expr` variable passed on (`println!($fmt)`), which keeps it in marked
 * parentheses.
 */
export function fragmentLiteral(node: Node, rows: ExpansionRows): Node {
  const inner = fragmentInner(node, rows);
  if (!inner) return node;
  const literal = fragmentLiteral(inner, rows);
  return isStringLiteral(literal.type) || literal.type === 'macro_invocation' ? literal : node;
}

/** The expression in the marked parentheses an `expr` variable keeps its operand in, if `node` is those. */
function fragmentInner(node: Node, rows?: ExpansionRows): Node | undefined {
  const [open, mark, inner] = node.children;
  const marked = node.type === 'parenthesized_expression' && open?.type === '(' && rows?.marked(mark, '/*expr*/');
  return marked ? inner : undefined;
}

/** The text `concat!` makes of one literal argument (`-1.5f64` is `-1.5`), or undefined for anything else. */
export function concatPiece(expr: Expr, written: string): string | undefined {
  switch (expr.kind) {
    case 'str':
    case 'char': {
      return expr.value;
    }
    case 'int': {
      return expr.byteLiteral ? undefined : expr.value.toString();
    }
    case 'bool': {
      return expr.value.toString();
    }
    case 'float': {
      return written.replaceAll('_', '').replace(/f(?:32|64)$/, '');
    }
    case 'unary': {
      if (expr.op !== '-') return undefined;
      if (expr.operand.kind === 'int')
        return expr.operand.byteLiteral ? undefined : `-${expr.operand.value.toString()}`;
      if (expr.operand.kind !== 'float') return undefined;
      return `-${written
        .slice(1)
        .trim()
        .replaceAll('_', '')
        .replace(/(?:[iu]\d+|[iu]size|f32|f64)$/, '')}`;
    }
    default: {
      return undefined;
    }
  }
}
