import type { Node } from '@willbooster/web-tree-sitter';

import type { ExecutionBudget } from '../interpreter/limits';
import type { Span } from './ast';
import { isComment, type Reparse, splitAttributes, syntaxError, unavailable } from './convertSyntax';
import { type Token, tokenText } from './macroRules';

/** The macros the standard library and the compiler give every crate, and those its modules give to `use`. */
const STD_MACROS = new Set([
  'addr_of',
  'addr_of_mut',
  'asm',
  'assert',
  'assert_eq',
  'assert_matches',
  'assert_ne',
  'cfg',
  'cfg_match',
  'cfg_select',
  'column',
  'compile_error',
  'concat',
  'concat_bytes',
  'concat_idents',
  'const_format_args',
  'dbg',
  'debug_assert',
  'debug_assert_eq',
  'debug_assert_matches',
  'debug_assert_ne',
  'env',
  'eprint',
  'eprintln',
  'file',
  'format',
  'format_args',
  'format_args_nl',
  'global_asm',
  'include',
  'include_bytes',
  'include_str',
  'is_x86_feature_detected',
  'join',
  'line',
  'log_syntax',
  'matches',
  'module_path',
  'naked_asm',
  'offset_of',
  'option_env',
  'panic',
  'pin',
  'print',
  'println',
  'ready',
  'stringify',
  'thread_local',
  'todo',
  'trace_macros',
  'try',
  'unimplemented',
  'unreachable',
  'vec',
  'write',
  'writeln',
]);

export function macroPath(node: Node, budget?: ExecutionBudget): string[] {
  const parts: string[] = [];
  let path: Node | null = node;
  while (path?.type === 'scoped_identifier') {
    budget?.spend();
    parts.push(path.childForFieldName('name')!.text.replace(/^r#/, ''));
    path = path.childForFieldName('path');
  }
  parts.push(path?.text.replace(/^r#/, '') ?? '');
  return parts.toReversed();
}

/** Reports a macro that no `macro_rules!` in scope defines: one of the standard library's is unavailable here. */
export function missingMacro(name: string, span: Span): never {
  if (name.includes('::') || STD_MACROS.has(name)) unavailable(span, `マクロ ${name}!`);
  return syntaxError(span, `マクロ ${name}! が見つかりません。`);
}

/** The code to reparse a user macro's expansion in an expression's place from, which may not end with a `;`. */
export function expressionExpansion(code: string, span: Span): string {
  if (code.trimEnd().endsWith(';')) {
    syntaxError(
      span,
      'このマクロは式の場所にあるので、展開を ; で終えられません（値を使わないなら、呼び出しの後に ; を書いてください）。'
    );
  }
  return `fn macro_expansion() { ${code} }`;
}

const PATH_TYPES = new Set(['type_identifier', 'scoped_type_identifier', 'primitive_type', 'generic_type']);

const expressionFragment = (code: string): string => `const V: () = ${code};`;
const typeFragment = (code: string): string => `type T = ${code};`;
const patternFragment = (code: string): string => `fn f() { match x { ${code} => () } }`;
const FRAGMENT_CONTEXTS: Partial<Record<string, (code: string) => string>> = {
  expr: expressionFragment,
  expr_2021: expressionFragment,
  ty: typeFragment,
  path: typeFragment,
  pat: patternFragment,
  pat_param: patternFragment,
  meta: (code) => `#[${code}] struct S;`,
  stmt: (code) => `fn f() { ${code}; }`,
  item: (code) => code,
  block: (code) => `fn f() ${code}`,
  vis: (code) => `${code} struct S;`,
};

export function checkFragment(reparse: Reparse, fragment: string, tokens: Token[]): boolean {
  const wrap = FRAGMENT_CONTEXTS[fragment];
  if (!wrap) return true;
  const source = wrap(tokenText(tokens));
  return reparse(source, (root) => acceptsFragment(root, fragment), 'probe') === true;
}

function acceptsFragment(root: Node, fragment: string): boolean {
  const node = root.firstNamedChild;
  if (!node) return false;
  if (fragment === 'stmt') {
    const body = node.childForFieldName('body');
    return body?.namedChildren.filter((child) => child.type !== 'empty_statement' && !isComment(child)).length === 1;
  }
  if (fragment === 'item') {
    if (root.namedChildCount !== 1) return false;
    return node.type !== 'expression_statement' || macroInvocationOf(node) !== undefined;
  }
  if (fragment === 'pat' || fragment === 'pat_param') return singleMacroPattern(root) !== undefined;
  if (fragment !== 'path') return true;
  const type = node.childForFieldName('type');
  return !!type && (PATH_TYPES.has(type.type) || (type.type === 'function_type' && !!type.childForFieldName('trait')));
}

export function singleMacroPattern(root: Node, allowGuard = false): Node | undefined {
  const match = root.descendantsOfType('match_expression')[0];
  const arms = match?.childForFieldName('body')?.namedChildren.filter((child) => child.type === 'match_arm');
  if (arms?.length !== 1) return undefined;
  const arm = arms[0];
  const pattern = arm.childForFieldName('pattern');
  if (!pattern || (!allowGuard && pattern.childForFieldName('condition'))) return undefined;
  const value = arm.childForFieldName('value');
  return arm.namedChildren.every((child) => child.id === pattern.id || child.id === value?.id || isComment(child))
    ? pattern
    : undefined;
}

export function macroInvocationOf(statement: Node): Node | undefined {
  return itemMacro(statement)?.target;
}

export function itemMacro(node: Node): { attributes: Node[]; target: Node } | undefined {
  const inner = node.type === 'expression_statement' ? node.namedChildren.find((child) => !isComment(child)) : node;
  if (!inner) return undefined;
  const { attributes, target } = splitAttributes(inner);
  return target?.type === 'macro_invocation' ? { attributes, target } : undefined;
}

export function firstExpression(root: Node): Node | undefined {
  const statement = root.namedChildren.find((child) => !isComment(child));
  return statement?.type === 'expression_statement'
    ? statement.namedChildren.find((child) => !isComment(child))
    : statement;
}
