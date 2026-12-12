import type { ExecutionBudget } from '../interpreter/limits';
import { blockExpressionEnd, leafText, opensClosure, startsOperand } from './macroHygiene';
import { beginsItem, isAngleOpener, isIdent, isPathStart, itemEnd, matchLiteral, nextAngleDepth } from './macroItems';
import { MacroError, type Part, type Token } from './macroRules';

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
  ident: (token) => token.kind === 'leaf' && token.text !== '_' && isIdent(token.text),
  lifetime: (token) => token.kind === 'leaf' && token.type === 'lifetime',
  block: (token) => token.kind === 'group' && token.open === '{',
};

export function checkLocalAmbiguity(
  repeated: Part | string | undefined,
  following: Part | string | undefined,
  token: Token | undefined,
  budget?: ExecutionBudget
): void {
  if (!token || !following || !repeated) return;
  budget?.spend(1 + (leafText(token)?.length ?? 0));
  const left = matchHead(repeated, token, budget);
  if (left === false) return;
  // A separator before another element may also be the list's optional trailing separator.
  if (typeof repeated === 'string' && repeated === following) return;
  const right = matchHead(following, token, budget);
  if (right === false) return;
  const parsed =
    (typeof following !== 'string' && following.kind === 'var') ||
    (typeof repeated !== 'string' && repeated.kind === 'var');
  if (left && right && parsed) {
    throw new MacroError('マクロの繰り返しとその直後のパターンのどちらにも一致するため、書き方が曖昧です。');
  }
  throw new MacroError('繰り返しとその直後のパターンの判別に構文の解析が必要なマクロは、この採点環境では使えません。');
}

/** True or false when the token alone settles the head, or undefined when parsing or a nullable choice is needed. */
function matchHead(part: Part | string, token: Token, budget?: ExecutionBudget): boolean | undefined {
  if (typeof part === 'string') return !token.at?.fragment && leafText(token) === part;
  if (part.kind === 'token') return !token.at?.fragment && leafText(token) === part.token.text;
  if (part.kind === 'group') return !token.at?.fragment && token.kind === 'group' && token.open === part.open;
  if (part.kind === 'rep') return undefined;
  return startsSimpleFragment(part.fragment ?? 'tt', token, budget);
}

function startsSimpleFragment(fragment: string, token: Token, budget?: ExecutionBudget): boolean | undefined {
  const original = token.at?.fragment?.kind;
  if (original) return forwardedHead(fragment, original, token, budget);
  if (fragment === 'literal') return literalStart(token);
  const matches = SINGLE_TOKEN_FRAGMENTS[fragment];
  if (matches) return matches(token);
  const text = leafText(token);
  if (text === ',' || text === '=>' || (text === ';' && fragment !== 'stmt')) return false;
  if (!startsFragment(fragment, text)) return false;
  return undefined;
}

function forwardedHead(
  fragment: string,
  original: string,
  token: Token,
  budget?: ExecutionBudget
): boolean | undefined {
  if (takesForwardedWhole(fragment, original)) return true;
  if (fragment === 'ident' || fragment === 'lifetime') return false;
  return acceptsForwarded(fragment, original) || mayReinterpret(fragment, original, token, budget) ? undefined : false;
}

/** Where a fragment that starts at `start` ends, or -1 if none does. */
export function matchFragment(
  fragment: string,
  tokens: Token[],
  start: number,
  following: Part | undefined,
  budget?: ExecutionBudget
): number {
  const token = tokens[start];
  const forwarded = matchForwarded(fragment, tokens, start, budget);
  if (forwarded !== undefined) return forwarded;
  if (fragment === 'literal') return matchLiteral(tokens, start);
  const single = SINGLE_TOKEN_FRAGMENTS[fragment] as ((token: Token) => boolean) | undefined;
  if (single) return token && single(token) ? start + 1 : -1;
  // An input that cannot start the fragment lets macro matching try the next rule.
  if (fragment === 'item') return beginsItem(tokens, start, budget) ? itemEnd(tokens, start, budget) : -1;
  if (fragment === 'vis') return visEnd(tokens, start);
  if (fragment === 'stmt')
    return blockExpressionEnd(tokens, start, budget) ?? matchUntilStop(fragment, tokens, start, following, budget);
  const begins = startsFragment(fragment, leafText(token));
  return begins ? matchUntilStop(fragment, tokens, start, following, budget) : -1;
}

function startsFragment(fragment: string, first: string | undefined): boolean {
  if (fragment === 'expr_2021' && (first === 'const' || first === '_')) return false;
  return fragment !== 'meta' || isPathStart(first);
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
  const stops = fragmentStops(fragment, following);
  const types = fragment === 'ty' || fragment === 'path';
  let depth = 0;
  let end = start;
  while (end < tokens.length && !(depth === 0 && stopsAt(tokens, start, end, stops, types))) {
    budget?.spend(1 + (leafText(tokens[end])?.length ?? 0));
    if (tokens[end].at?.fragment) {
      end = forwardedEnd(tokens, end, budget);
      continue;
    }
    if (EXPRESSIONS.has(fragment) && opensClosure(tokens, start, end, budget)) {
      end = closureParamsEnd(tokens, end, budget);
      continue;
    }
    const text = leafText(tokens[end]);
    const opens = types || depth > 0 || (isAngleOpener(text) && startsOperand(tokens, start, end, budget));
    depth = nextAngleDepth(text, depth, opens);
    end++;
  }
  return end > start ? end : -1;
}

function fragmentStops(fragment: string, following: Part | undefined): Set<string> {
  const stops = new Set<string>(STOPS[fragment]);
  if (following?.kind === 'token') stops.add(following.token.text);
  if (following?.kind === 'rep' && following.separator) stops.add(following.separator);
  return stops;
}

function matchForwarded(
  fragment: string,
  tokens: Token[],
  start: number,
  budget?: ExecutionBudget
): number | undefined {
  const opaque = tokens[start]?.at?.fragment;
  if (!opaque) return;
  if (takesForwardedWhole(fragment, opaque.kind)) return forwardedEnd(tokens, start, budget);
  if (fragment === 'ident' || fragment === 'lifetime') return -1;
  if (acceptsForwarded(fragment, opaque.kind)) return;
  if (!mayReinterpret(fragment, opaque.kind, tokens[start], budget)) return -1;
  throw new MacroError('異なる種類として受け取り直すマクロの構文片は、この採点環境では使えません。');
}

function takesForwardedWhole(fragment: string | undefined, original: string): boolean {
  return fragment === 'tt' || (fragment === original && ['literal', 'block', 'item', 'vis'].includes(original));
}

function acceptsForwarded(fragment: string, original: string): boolean {
  if (original === fragment) return true;
  if (EXPRESSIONS.has(fragment)) return ['expr', 'expr_2021', 'literal', 'block', 'path'].includes(original);
  if (fragment === 'pat' || fragment === 'pat_param') return ['literal', 'path', 'pat', 'pat_param'].includes(original);
  return fragment === 'ty' && original === 'path';
}

/** Whether rustc would enter the parser for a forwarded kind we cannot reinterpret. */
function mayReinterpret(fragment: string, original: string, token: Token, budget?: ExecutionBudget): boolean {
  const expr = original === 'expr' || original === 'expr_2021';
  switch (fragment) {
    case 'literal': {
      return expr && startsWithLiteral(token, budget);
    }
    case 'expr':
    case 'expr_2021':
    case 'ty': {
      return false;
    }
    case 'pat':
    case 'pat_param': {
      return expr || original === 'ty' || original === 'meta';
    }
    case 'block': {
      return expr || original === 'literal' || original === 'stmt';
    }
    case 'path':
    case 'meta': {
      return !['item', 'block', 'vis'].includes(original);
    }
    default: {
      return true;
    }
  }
}

function startsWithLiteral(token: Token, budget?: ExecutionBudget): boolean {
  let first = token;
  while (first.kind === 'group' && first.invisible && first.tokens.length > 0) {
    budget?.spend();
    first = first.tokens[0];
  }
  return literalStart(first);
}

function literalStart(token: Token): boolean {
  return leafText(token) === '-' || matchLiteral([token], 0) !== -1;
}

function forwardedEnd(tokens: Token[], start: number, budget?: ExecutionBudget): number {
  const fragment = tokens[start].at!.fragment;
  let end = start + 1;
  while (end < tokens.length && tokens[end].at?.fragment === fragment) {
    budget?.spend();
    end++;
  }
  return end;
}

function stopsAt(tokens: Token[], start: number, index: number, stops: ReadonlySet<string>, types: boolean): boolean {
  if (tokens[index].at?.fragment || !stops.has(stopText(tokens[index], index > start) ?? '')) return false;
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

function closureParamsEnd(tokens: Token[], index: number, budget?: ExecutionBudget): number {
  for (let end = index + 1; end < tokens.length; end++) {
    budget?.spend();
    if (leafText(tokens[end]) === '|') return end + 1;
  }
  return tokens.length;
}
