import { leafText } from './macroHygiene';
import type { Token } from './macroRules';

const QUALIFIERS = new Set(['pub', 'const', 'unsafe', 'async', 'extern', 'default', 'safe']);

/** The keywords of items whose `{ ... }` body ends them; the others end at their `;`. */
const BODY_ITEMS = new Set(['fn', 'impl', 'trait', 'mod', 'enum', 'macro_rules']);

/**
 * Where one item from `start` ends: after its body (`fn f() {}`, `impl X {}`, a braced struct or union, a macro
 * called with braces) or after its `;` (`const C: i32 = 3;`, `struct S(i32);`, `use a::{b, c};`), or -1.
 */
export function itemEnd(tokens: Token[], start: number): number {
  let keyword: string | undefined;
  for (let index = start; index < tokens.length; index++) {
    const token = tokens[index];
    const text = leafText(token);
    if (text === ';') return index + 1;
    if (keyword === undefined && text !== undefined && /^[a-z_]+$/.test(text) && !QUALIFIERS.has(text)) keyword = text;
    const isBody = token.kind === 'group' && token.open === '{';
    if (!isBody) continue;
    const braced = keyword !== undefined && (BODY_ITEMS.has(keyword) || keyword === 'struct' || keyword === 'union');
    if (braced || leafText(tokens[index - 1]) === '!') return index + 1;
  }
  return -1;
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
export function beginsItem(tokens: Token[], start: number): boolean {
  const first = leafText(tokens[start]);
  if (first === '#' || (first !== undefined && ITEM_KEYWORDS.has(first))) return true;
  return isPathStart(first) && leafText(tokens[start + 1]) === '!';
}

export function isPathStart(text: string | undefined): boolean {
  return text !== undefined && (text === '::' || /^(?:r#)?[\p{L}_][\p{L}\p{N}_]*$/u.test(text));
}
