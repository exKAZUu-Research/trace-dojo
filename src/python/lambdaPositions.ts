import type { Node } from '@willbooster/web-tree-sitter';

import { field, namedChildren } from './convertNodes';

/** Node types whose brackets enclose everything below them. */
const BRACKETED_TYPES = new Set([
  'parenthesized_expression',
  'tuple',
  'list',
  'set',
  'dictionary',
  'argument_list',
  'list_comprehension',
  'set_comprehension',
  'dictionary_comprehension',
  'generator_expression',
]);

/**
 * Whether a replacement field holds a lambda outside every bracket, whose colon CPython's tokenizer reads as the start
 * of the format specifier.
 */
export function hasUnbracketedLambda(node: Node): boolean {
  if (node.type === 'lambda') return true;
  if (BRACKETED_TYPES.has(node.type)) return false;
  // Only the subscripted value of `a[i]` lies outside its brackets.
  if (node.type === 'subscript') return hasUnbracketedLambda(field(node, 'value'));
  return namedChildren(node).some((child) => hasUnbracketedLambda(child));
}

/** The operators whose operands CPython's grammar reads below the level of an expression, where a lambda cannot stand. */
const OPERATOR_TYPES = new Set([
  'not_operator',
  'boolean_operator',
  'comparison_operator',
  'binary_operator',
  'unary_operator',
  'await',
]);

/** The diagnostic for a lambda used as an operand of an operator without parentheses, as in `not lambda: x`, which CPython refuses. */
export function lambdaOperandError(lambda: Node): string | undefined {
  return lambda.parent && OPERATOR_TYPES.has(lambda.parent.type)
    ? '演算子の前後に lambda を書くときは、( ) で囲んでください。'
    : undefined;
}
