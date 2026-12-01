import type { ExecutionBudget } from '../interpreter/limits';
import { leafText, opensClosure } from './macroHygiene';
import { beginsItem, isPathStart, itemEnd, matchLiteral } from './macroItems';
import type { Part, Token } from './macroRules';

/** What may follow each kind of fragment, where rustc ends the fragment. */
const STOPS: Record<string, ReadonlySet<string>> = {
  expr: new Set([',', ';', '=>']),
  expr_2021: new Set([',', ';', '=>']),
  stmt: new Set([',', ';', '=>']),
  ty: new Set([',', ';', '=>', '=', '|', '{', '[', ':', '>', 'as', 'where']),
  path: new Set([',', ';', '=>', '=', '|', '{', '[', ':', '>', 'as', 'where']),
  pat: new Set([',', '=>', '=', 'if', 'in']),
  pat_param: new Set([',', '=>', '=', '|', 'if', 'in']),
  item: new Set<string>(),
  vis: new Set([',']),
  meta: new Set([',', ';']),
};

const SINGLE_TOKEN_FRAGMENTS: Record<string, (token: Token) => boolean> = {
  tt: () => true,
  ident: (token) => token.kind === 'leaf' && /^(?:r#)?[\p{L}_][\p{L}\p{N}_]*$/u.test(token.text) && token.text !== '_',
  lifetime: (token) => token.kind === 'leaf' && token.type === 'lifetime',
  block: (token) => token.kind === 'group' && token.open === '{',
};

/** Where a fragment that starts at `start` ends, or -1 if none does. */
export function matchFragment(
  fragment: string,
  tokens: Token[],
  start: number,
  following: Part | undefined,
  budget?: ExecutionBudget
): number {
  const token = tokens[start];
  if (fragment === 'literal') return matchLiteral(tokens, start);
  const single = SINGLE_TOKEN_FRAGMENTS[fragment] as ((token: Token) => boolean) | undefined;
  if (single) return token && single(token) ? start + 1 : -1;
  // rustc tells from the first token whether an item or a meta can begin, and tries the next rule when neither can.
  if (fragment === 'item') return beginsItem(tokens, start) ? itemEnd(tokens, start, budget) : -1;
  const first = leafText(token);
  if (fragment === 'expr_2021' && (first === 'const' || first === '_')) return -1;
  const begins = fragment !== 'meta' || isPathStart(first);
  return begins ? matchUntilStop(fragment, tokens, start, following, budget) : -1;
}

/**
 * A fragment of several tokens (`expr`, `ty`, `pat`, ...), which runs up to a token that may follow it. A stop counts
 * only outside generic arguments (`Vec<i32>`, `HashMap<K, V>`, `f::<T>`) and a closure's parameters (`|a, b|`).
 */
function matchUntilStop(
  fragment: string,
  tokens: Token[],
  start: number,
  following: Part | undefined,
  budget?: ExecutionBudget
): number {
  if (fragment === 'vis') return visEnd(tokens, start);
  const stops = new Set<string>(STOPS[fragment]);
  if (following?.kind === 'token') stops.add(following.token.text);
  if (following?.kind === 'rep' && following.separator) stops.add(following.separator);
  const types = fragment === 'ty' || fragment === 'path';
  let depth = 0;
  let end = start;
  while (end < tokens.length && !(depth === 0 && stopsAt(tokens, start, end, stops, types))) {
    budget?.spend(1 + (leafText(tokens[end])?.length ?? 0));
    if (EXPRESSIONS.has(fragment) && opensClosure(tokens, start, end)) {
      end = closureParamsEnd(tokens, end, budget);
      continue;
    }
    // In an expression, `<` opens generic arguments after `::`, and any `<` within those does (`::<Vec<i32>, E>`).
    const opens = types || depth > 0 || leafText(tokens[end - 1]) === '::';
    depth = Math.max(0, depth + angleChange(leafText(tokens[end]), opens, depth));
    end++;
  }
  return end > start ? end : -1;
}

function stopsAt(tokens: Token[], start: number, index: number, stops: ReadonlySet<string>, types: boolean): boolean {
  if (!stops.has(stopText(tokens[index], index > start) ?? '')) return false;
  // A type goes on into a bracket group after `&`, `*const` or `dyn` (`&[u8]`), ending only after a complete type.
  return !types || tokens[index].kind !== 'group' || endsType(tokens, index - 1);
}

/**
 * Whether a type can end with the token at `index`: a name (not `dyn`, `impl`, `mut` or `const`), `>`, a bracket group,
 * or a lifetime bound after `+` (`dyn Debug + 'static`), unlike the lifetime of a reference (`&'a [u8]`).
 */
function endsType(tokens: Token[], index: number): boolean {
  const token = tokens[index];
  if (token?.kind === 'group') return true;
  if (token?.kind === 'leaf' && token.type === 'lifetime') return leafText(tokens[index - 1]) === '+';
  const text = leafText(token);
  return text === '>' || (isPathStart(text) && text !== '::' && !['dyn', 'impl', 'mut', 'const'].includes(text!));
}

/** A visibility: `pub`, `pub(..)`, or nothing, which a `vis` fragment may also match. */
function visEnd(tokens: Token[], start: number): number {
  if (leafText(tokens[start]) !== 'pub') return start;
  const next = tokens[start + 1];
  return next?.kind === 'group' && next.open === '(' ? start + 2 : start + 1;
}

const EXPRESSIONS = new Set(['expr', 'expr_2021', 'stmt']);

/** The text a stop is told by: a leaf's, or a group's opening bracket after the fragment's first token (`i32 { .. }`). */
function stopText(token: Token, afterFirst: boolean): string | undefined {
  if (token.kind === 'group') return afterFirst ? token.open : undefined;
  return token.text;
}

/** How a token changes the depth of generic arguments: `<` opens them where it can, `>` and `>>` close them. */
function angleChange(text: string | undefined, opens: boolean, depth: number): number {
  if (text === '<' && opens) return 1;
  if (depth === 0) return 0;
  return text === '>' ? -1 : text === '>>' ? -2 : 0;
}

function closureParamsEnd(tokens: Token[], index: number, budget?: ExecutionBudget): number {
  for (let end = index + 1; end < tokens.length; end++) {
    budget?.spend();
    if (leafText(tokens[end]) === '|') return end + 1;
  }
  return tokens.length;
}
