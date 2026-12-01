import type { Node } from '@willbooster/web-tree-sitter';

import type { ExecutionBudget } from '../interpreter/limits';
import { leafText } from './macroHygiene';
import type { Token } from './macroRules';

const QUALIFIERS = new Set(['pub', 'const', 'unsafe', 'async', 'extern', 'default', 'safe']);

/** The keywords of items whose `{ ... }` body ends them; the others end at their `;`. */
const BODY_ITEMS = new Set(['fn', 'impl', 'trait', 'mod', 'enum', 'macro_rules']);

/**
 * Where one item from `start` ends: after its body (`fn f() {}`, `impl X {}`, a braced struct or union, a macro
 * called with braces) or after its `;` (`const C: i32 = 3;`, `struct S(i32);`, `use a::{b, c};`), or -1.
 */
export function itemEnd(tokens: Token[], start: number, budget?: ExecutionBudget): number {
  const bang = itemMacroBang(tokens, start, budget);
  let keyword: string | undefined;
  let angleDepth = 0;
  for (let index = start; index < tokens.length; index++) {
    const token = tokens[index];
    const text = leafText(token);
    budget?.spend(1 + (text?.length ?? 0));
    if (text === ';') return index + 1;
    angleDepth = nextAngleDepth(text, angleDepth);
    if (keyword === undefined && text !== undefined && isIdent(text) && !QUALIFIERS.has(text)) keyword = text;
    const isBody = token.kind === 'group' && token.open === '{';
    if (!isBody || angleDepth > 0) continue;
    const braced = keyword !== undefined && (BODY_ITEMS.has(keyword) || keyword === 'struct' || keyword === 'union');
    if (braced || index - 1 === bang) return index + 1;
  }
  return -1;
}

function itemMacroBang(tokens: Token[], start: number, budget?: ExecutionBudget): number | undefined {
  let head = start;
  while (leafText(tokens[head]) === '#' && isAttributeBody(tokens[head + 1])) {
    budget?.spend();
    head += 2;
  }
  return macroBang(tokens, head, budget);
}

/** A literal, with a `-` before a number. */
export function matchLiteral(tokens: Token[], start: number): number {
  const token = tokens[start];
  if (token?.kind !== 'leaf') return -1;
  if (token.text === '-') {
    const next = tokens[start + 1];
    return next?.kind === 'leaf' && next.type.endsWith('_literal') ? start + 2 : -1;
  }
  return token.type.endsWith('_literal') || token.text === 'true' || token.text === 'false' ? start + 1 : -1;
}

const ITEM_KEYWORDS = new Set([
  'fn',
  'struct',
  'enum',
  'union',
  'impl',
  'trait',
  'mod',
  'use',
  'const',
  'static',
  'type',
  'unsafe',
  'extern',
  'async',
  'pub',
  'macro_rules',
]);

/** Whether an item can begin at `start`, as rustc tells before it picks a rule: an attribute, a keyword, or a macro. */
export function beginsItem(tokens: Token[], start: number, budget?: ExecutionBudget): boolean {
  const first = leafText(tokens[start]);
  if (first === '#' || (first !== undefined && ITEM_KEYWORDS.has(first))) return true;
  return macroBang(tokens, start, budget) !== undefined;
}

function macroBang(tokens: Token[], start: number, budget?: ExecutionBudget): number | undefined {
  let index = leafText(tokens[start]) === '::' ? start + 1 : start;
  for (;;) {
    const segment = leafText(tokens[index]);
    budget?.spend(1 + (segment?.length ?? 0));
    if (segment === '::' || !isPathStart(segment)) return;
    const next = leafText(tokens[index + 1]);
    if (next !== '::') return next === '!' ? index + 1 : undefined;
    index += 2;
  }
}

export function isIdent(text: string): boolean {
  return /^(?:r#)?[\p{XID_Start}_]\p{XID_Continue}*$/u.test(text);
}

export function nextAngleDepth(text: string | undefined, depth: number, opens = true): number {
  if (isAngleOpener(text) && opens) return depth + text.length;
  return text === '>' || text === '>>' ? Math.max(0, depth - text.length) : depth;
}

export function isAngleOpener(text: string | undefined): text is '<' | '<<' {
  return text === '<' || text === '<<';
}

export function startsWordOrQuote(text: string): boolean {
  return /^[\p{XID_Continue}'"]/u.test(text);
}

export function isPathStart(text: string | undefined): boolean {
  return text !== undefined && (text === '::' || isIdent(text));
}

export function isPlainPathType(tokens: Token[]): boolean {
  const first = leafText(tokens[0]);
  if (!isPathStart(first) || NON_PATH_TYPE_KEYWORDS.has(first!)) return false;
  return tokens.every((token) => leafText(token) !== '+');
}

const NON_PATH_TYPE_KEYWORDS = new Set(['_', 'dyn', 'impl', 'fn', 'unsafe', 'extern', 'for']);

/**
 * A captured path remains a single fragment before `::`. A path captured as `ty` also stays grouped before
 * parentheses or braces so expansion cannot turn the type fragment into a tuple or struct constructor.
 */
export function barePath(token: Token, next: Token | undefined): token is Token & { kind: 'group' } {
  if (token.kind !== 'group' || !token.path || leafText(next) === '::') return false;
  return token.path === true || next?.kind !== 'group' || next.open === '<' || next.open === '[';
}

/**
 * A bare path's tokens, marked when a `{ }` body follows: a pattern's path takes it (`let $p { x } = v`), but rustc
 * keeps an expression's path fragment one node, which no struct literal body follows (`$p { x: 1 }`).
 */
export function barePathTokens(group: Token & { kind: 'group' }, next: Token | undefined): Token[] {
  if (next?.kind !== 'group' || next.open !== '{') return group.tokens;
  const at = group.at && { ...group.at, marker: true as const };
  return [{ kind: 'leaf', text: PATH_BODY_MARK, type: 'block_comment', at }, ...group.tokens];
}

export const PATH_BODY_MARK = '/*path*/';

/** In a token tree, tree-sitter splits a lifetime (`'a`) into a quote and a name, which this joins again. */
export function mergedLifetime(leaves: (Token & { kind: 'leaf' })[], node: Node, lastEnd: number | undefined): boolean {
  const previous = leaves.at(-1);
  if (lastEnd !== node.startIndex || previous?.type !== "'" || !isIdent(node.text)) return false;
  leaves[leaves.length - 1] = { ...previous, text: `'${node.text}`, type: 'lifetime' };
  return true;
}

/** The words a statement that ends in its own block starts with. */
const BLOCK_LIKE = new Set(
  'if match loop while for unsafe pub fn struct enum union impl trait mod macro_rules'.split(' ')
);

/**
 * Whether a statement needs no `;` after it: an empty one, one ending in `;`, or a block-like one ending in its block
 * (`if c { .. }`, `loop { .. }`, an item), unlike an expression ending in a struct literal (`x = S { .. }`).
 */
export function endsStatement(tokens: Token[]): boolean {
  const last = tokens.at(-1);
  if (last === undefined || leafText(last) === ';') return true;
  if (last.kind !== 'group' || last.open !== '{') return false;
  // Outer attributes (`#[allow(..)] let x = S { .. }`) do not tell what the statement is.
  let start = 0;
  while (leafText(tokens[start]) === '#' && isAttributeBody(tokens[start + 1])) start += 2;
  const first = tokens.at(start);
  if (!first) return false;
  const label = first.kind === 'leaf' && first.type === 'lifetime' && leafText(tokens[start + 1]) === ':';
  return (first.kind === 'group' && first.open === '{') || label || BLOCK_LIKE.has(leafText(first) ?? '');
}

function isAttributeBody(token: Token | undefined): boolean {
  return token?.kind === 'group' && token.open === '[';
}
