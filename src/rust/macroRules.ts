import type { Node } from '@willbooster/web-tree-sitter';

import type { Span } from './ast';
import { INNER_ATTRIBUTE_PLACE, innerDocText, rejectAttributeDocComments } from './convertAttributes';
import { hygienic, isFormatMacro, leafText, opensClosure } from './macroHygiene';
import {
  barePath,
  beginsItem,
  isPathStart,
  isPlainPathType,
  itemEnd,
  matchLiteral,
  mergedLifetime,
} from './macroItems';

/**
 * A token of a macro's input or rules: a single token, or a group in delimiters with the tokens inside. `spaced` tells
 * whether the source has a space before it (before the closing delimiter, for `closeSpaced`), which `stringify!` keeps.
 * `at` is where a token written in the program stands.
 */
export type Token =
  | { kind: 'leaf'; text: string; type: string; spaced?: boolean; fromRule?: true; at?: Span }
  | {
      kind: 'group';
      open: string;
      close: string;
      tokens: Token[];
      spaced?: boolean;
      closeSpaced?: boolean;
      /**
       * An `expr`, `ty` or `path` variable's tokens, which stay one node as parentheses would but which `stringify!`
       * shows bare.
       */
      invisible?: true;
      /** A `literal` variable's tokens, which stay grouped only where a postfix operator follows them. */
      literal?: true;
      /** A `ty` or `path` variable's plain path, which stays grouped only before `::`. */
      path?: true | 'type';
    };

type Part =
  | { kind: 'token'; token: Token & { kind: 'leaf' } }
  | { kind: 'group'; open: string; close: string; parts: Part[]; spaced?: boolean; closeSpaced?: boolean }
  | { kind: 'var'; name: string; fragment: string | undefined }
  | { kind: 'rep'; parts: Part[]; separator: string | undefined; op: '*' | '+' | '?' };

export interface MacroRule {
  matcher: Part[];
  transcriber: Part[];
}

type Binding = { kind: 'one'; tokens: Token[]; fragment: string } | { kind: 'rep'; rounds: Map<string, Binding>[] };

export class MacroError extends Error {}

const LEAF_TYPES = new Set(['string_literal', 'raw_string_literal', 'char_literal', 'lifetime', 'metavariable']);

export function isStringLiteral(type: string): boolean {
  return type === 'string_literal' || type === 'raw_string_literal';
}
const CLOSERS: Record<string, string> = { '(': ')', '[': ']', '{': '}' };

const DOC_ATTRIBUTE_START = [
  ['#', '#'],
  ['!', '!'],
  ['[', '['],
  ['doc', 'identifier'],
  ['=', '='],
] as const;

/** The tokens of a token tree, inside its outer delimiters, grouped by the delimiters within. */
// code-gauge-allow functionCognitiveComplexity -- Recovers lifetimes and repetition separators that tree-sitter splits or leaves out.
// code-gauge-allow functionNcss -- One walk recovers lifetimes and repetition separators; splitting it would only pass its state around.
export function tokensOf(tree: Node, spanOf?: (node: Node) => Span): Token[] {
  rejectAttributeDocComments(tree);
  const leaves: (Token & { kind: 'leaf' })[] = [];
  let lastEnd: number | undefined;
  const push = (text: string, type: string, start: number, end: number, at?: Span): void => {
    leaves.push({ kind: 'leaf', text, type, spaced: lastEnd !== undefined && start > lastEnd, at });
    lastEnd = end;
  };
  const visit = (node: Node): void => {
    if (node.type === 'line_comment' || node.type === 'block_comment') {
      // Comments are not tokens, except the mark of an `expr` variable's parentheses and an inner doc comment, which
      // rustc reads as `#![doc = "..."]` (where an inner attribute must stand, too).
      if (MARKS.has(node.text)) leaves.push({ kind: 'leaf', text: node.text, type: 'block_comment' });
      const doc = innerDocText(node);
      if (doc === undefined) return;
      const at = node.startIndex;
      for (const [text, type] of DOC_ATTRIBUTE_START) push(text, type, at, at);
      push(JSON.stringify(doc), 'string_literal', at, node.endIndex);
      push(']', ']', node.endIndex, node.endIndex);
      return;
    }
    if (node.childCount === 0 || LEAF_TYPES.has(node.type) || node.type.endsWith('_literal')) {
      if (!mergedLifetime(leaves, node)) push(node.text, node.type, node.startIndex, node.endIndex, spanOf?.(node));
      else lastEnd = node.endIndex;
      return;
    }
    let end = node.startIndex;
    for (const child of node.children) {
      // tree-sitter leaves a repetition's separator (`$(...),*`) out of its tree, so it comes from the text.
      if (node.type.startsWith('token_repetition')) {
        const raw = node.text.slice(end - node.startIndex, child.startIndex - node.startIndex);
        const start = end + raw.indexOf(raw.trim());
        if (raw.trim()) push(raw.trim(), raw.trim(), start, start + raw.trim().length);
      }
      visit(child);
      end = child.endIndex;
    }
  };
  visit(tree);
  const [grouped] = group(leaves, 0);
  const outer = grouped[0];
  return outer?.kind === 'group' ? outer.tokens : grouped;
}

function group(leaves: (Token & { kind: 'leaf' })[], start: number, close?: string): [Token[], number] {
  const tokens: Token[] = [];
  let index = start;
  while (index < leaves.length) {
    const leaf = leaves[index];
    if (close !== undefined && leaf.text === close) return [tokens, index + 1];
    const closer = CLOSERS[leaf.text];
    if (closer && leaf.type === leaf.text) {
      const [inner, next] = group(leaves, index + 1, closer);
      const closeSpaced = leaves[next - 1]?.spaced;
      const mark = MARKS.get((inner[0] as { text?: string } | undefined)?.text ?? '');
      tokens.push({
        kind: 'group',
        open: leaf.text,
        close: closer,
        tokens: mark ? inner.slice(1) : inner,
        spaced: leaf.spaced,
        closeSpaced,
        ...mark,
      });
      index = next;
      continue;
    }
    tokens.push(leaf);
    index++;
  }
  if (close !== undefined) throw new MacroError(`閉じ括弧 ${close} が足りません。`);
  return [tokens, index];
}

export function parseParts(tokens: Token[], matcher: boolean): Part[] {
  const parts: Part[] = [];
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    const next = tokens[index + 1];
    let read: [Part, number];
    if (token.kind === 'group') {
      const { open, close, spaced, closeSpaced } = token;
      read = [{ kind: 'group', open, close, parts: parseParts(token.tokens, matcher), spaced, closeSpaced }, index];
    } else if (token.type === 'metavariable') {
      read = parseVar(tokens, index, matcher);
    } else if (token.text === '$' && next?.kind === 'group' && next.open === '(') {
      read = parseRepetition(tokens, index, matcher);
    } else {
      read = [{ kind: 'token', token }, index];
    }
    parts.push(read[0]);
    index = read[1];
  }
  return parts;
}

/** `$x:expr` in a matcher, or `$x` in a transcriber, and the index of its last token. */
function parseVar(tokens: Token[], index: number, matcher: boolean): [Part, number] {
  const name = (tokens[index] as Token & { kind: 'leaf' }).text.slice(1);
  if (!matcher || name === 'crate') return [{ kind: 'var', name, fragment: undefined }, index];
  const colon = tokens[index + 1];
  const fragment = tokens[index + 2];
  if (colon?.kind !== 'leaf' || colon.text !== ':' || fragment?.kind !== 'leaf') {
    throw new MacroError(`マクロの規則の $${name} には、:expr のように種類を書いてください。`);
  }
  if (!FRAGMENTS.has(fragment.text)) throw new MacroError(`マクロの変数の種類 ${fragment.text} はありません。`);
  return [{ kind: 'var', name, fragment: fragment.text }, index + 2];
}

/** A repetition with its separator and operator, and the index of its last token. */
function parseRepetition(tokens: Token[], index: number, matcher: boolean): [Part, number] {
  const inner = parseParts((tokens[index + 1] as Token & { kind: 'group' }).tokens, matcher);
  if (matcher && inner.length === 0) throw new MacroError('マクロの繰り返し $( ... ) の中が空で、何にも一致しません。');
  let cursor = index + 2;
  let separator: string | undefined;
  const after = tokens[cursor];
  // A repetition operator right after the group is the operator: it can never be the separator.
  if (after?.kind === 'leaf' && !['*', '+', '?'].includes(after.text)) {
    separator = after.text;
    cursor++;
  }
  const op = tokens[cursor];
  if (!isRepetitionOp(op))
    throw new MacroError('マクロの繰り返し $( ... ) の後には、*、+、? のどれかを書いてください。');
  return [{ kind: 'rep', parts: inner, separator, op: op.text as '*' | '+' | '?' }, cursor];
}

function isRepetitionOp(token: Token | undefined): token is Token & { kind: 'leaf' } {
  return token?.kind === 'leaf' && (token.text === '*' || token.text === '+' || token.text === '?');
}

const FRAGMENTS = new Set([
  'expr',
  'expr_2021',
  'ident',
  'ty',
  'tt',
  'literal',
  'pat',
  'pat_param',
  'stmt',
  'block',
  'item',
  'path',
  'lifetime',
  'vis',
  'meta',
]);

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

/**
 * Expands an invocation with the first rule whose matcher matches its tokens, giving the tokens of the result; the
 * rule's own variables take the number of the expansion in the program.
 */
export function expand(
  rules: MacroRule[],
  input: Token[],
  name: string,
  expansion: number,
  macros: ReadonlyMap<string, MacroRule[]>
): Token[] {
  for (const rule of rules) {
    const bindings = new Map<string, Binding>();
    if (matchParts(rule.matcher, input, 0, bindings) === input.length) {
      const output = transcribe(rule.transcriber, bindings);
      if (output.some((token, index) => leafText(token) === '#' && leafText(output[index + 1]) === '!')) {
        throw new MacroError(INNER_ATTRIBUTE_PLACE);
      }
      return hygienic(output, expansion, (macro) => formatsInput(macro, macros, new Set()));
    }
  }
  throw new MacroError(`マクロ ${name}! の規則に、この書き方に合うものがありません。`);
}

/** Whether a macro may pass its input on to a format string: a format macro, or a user macro whose rules invoke one. */
function formatsInput(name: string, macros: ReadonlyMap<string, MacroRule[]>, seen: Set<string>): boolean {
  if (isFormatMacro(name)) return true;
  const rules = macros.get(name);
  if (!rules || seen.has(name)) return false;
  seen.add(name);
  return rules.some((rule) => invokedMacros(rule.transcriber).some((macro) => formatsInput(macro, macros, seen)));
}

/** The names of the macros a transcriber invokes (`println` of `println!(...)`). */
function invokedMacros(parts: Part[]): string[] {
  return parts.flatMap((part, index) => {
    if (part.kind === 'group' || part.kind === 'rep') return invokedMacros(part.parts);
    const before = parts[index - 1];
    return part.kind === 'token' && part.token.text === '!' && before?.kind === 'token' ? [before.token.text] : [];
  });
}

/** Matches parts against tokens from `start`, binding variables, and gives the position after them, or -1. */
function matchParts(parts: Part[], tokens: Token[], start: number, bindings: Map<string, Binding>): number {
  let position = start;
  for (const [index, part] of parts.entries()) {
    position = matchPart(part, parts[index + 1], tokens, position, bindings);
    if (position < 0) return -1;
  }
  return position;
}

function matchPart(
  part: Part,
  following: Part | undefined,
  tokens: Token[],
  position: number,
  bindings: Map<string, Binding>
): number {
  const token = tokens[position];
  switch (part.kind) {
    case 'token': {
      return token?.kind === 'leaf' && token.text === part.token.text ? position + 1 : -1;
    }
    case 'group': {
      if (token?.kind !== 'group' || token.open !== part.open) return -1;
      return matchParts(part.parts, token.tokens, 0, bindings) === token.tokens.length ? position + 1 : -1;
    }
    case 'var': {
      const end = matchFragment(part.fragment ?? 'tt', tokens, position, following);
      if (end >= 0)
        bindings.set(part.name, { kind: 'one', tokens: tokens.slice(position, end), fragment: part.fragment ?? 'tt' });
      return end;
    }
    case 'rep': {
      return matchRepetition(part, tokens, position, bindings);
    }
  }
}

// code-gauge-allow functionCognitiveComplexity -- Follows the macro_rules repetition matcher of rustc.
function matchRepetition(
  part: Part & { kind: 'rep' },
  tokens: Token[],
  start: number,
  bindings: Map<string, Binding>
): number {
  const rounds: Map<string, Binding>[] = [];
  let position = start;
  for (;;) {
    let cursor = position;
    if (rounds.length > 0 && part.separator !== undefined) {
      const separator = tokens[cursor];
      if (separator?.kind !== 'leaf' || separator.text !== part.separator) break;
      cursor++;
    }
    const round = new Map<string, Binding>();
    const end = matchParts(part.parts, tokens, cursor, round);
    if (end < 0 || end === cursor) break;
    rounds.push(round);
    position = end;
    if (part.op === '?') break;
  }
  if (part.op === '+' && rounds.length === 0) return -1;
  for (const name of variablesIn(part.parts)) bindings.set(name, { kind: 'rep', rounds });
  return position;
}

function variablesIn(parts: Part[]): string[] {
  return parts.flatMap((part) => {
    if (part.kind === 'var') return [part.name];
    if (part.kind === 'group' || part.kind === 'rep') return variablesIn(part.parts);
    return [];
  });
}

const SINGLE_TOKEN_FRAGMENTS: Record<string, (token: Token) => boolean> = {
  tt: () => true,
  ident: (token) => token.kind === 'leaf' && /^(?:r#)?[\p{L}_][\p{L}\p{N}_]*$/u.test(token.text) && token.text !== '_',
  lifetime: (token) => token.kind === 'leaf' && token.type === 'lifetime',
  block: (token) => token.kind === 'group' && token.open === '{',
};

/** Where a fragment that starts at `start` ends, or -1 if none does. */
function matchFragment(fragment: string, tokens: Token[], start: number, following: Part | undefined): number {
  const token = tokens[start];
  if (fragment === 'literal') return matchLiteral(tokens, start);
  const single = SINGLE_TOKEN_FRAGMENTS[fragment] as ((token: Token) => boolean) | undefined;
  if (single) return token && single(token) ? start + 1 : -1;
  // rustc tells from the first token whether an item or a meta can begin, and tries the next rule when neither can.
  if (fragment === 'item') return beginsItem(tokens, start) ? itemEnd(tokens, start) : -1;
  const begins = fragment !== 'meta' || isPathStart(leafText(token));
  return begins ? matchUntilStop(fragment, tokens, start, following) : -1;
}

/**
 * A fragment of several tokens (`expr`, `ty`, `pat`, ...), which runs up to a token that may follow it. A stop counts
 * only outside generic arguments (`Vec<i32>`, `HashMap<K, V>`, `f::<T>`) and a closure's parameters (`|a, b|`).
 */
function matchUntilStop(fragment: string, tokens: Token[], start: number, following: Part | undefined): number {
  if (fragment === 'vis') return visEnd(tokens, start);
  const stops = new Set<string>(STOPS[fragment]);
  if (following?.kind === 'token') stops.add(following.token.text);
  if (following?.kind === 'rep' && following.separator) stops.add(following.separator);
  const types = fragment === 'ty' || fragment === 'path';
  let depth = 0;
  let end = start;
  while (end < tokens.length && !(depth === 0 && stopsAt(tokens, start, end, stops, types))) {
    if (EXPRESSIONS.has(fragment) && opensClosure(tokens, start, end)) {
      end = closureParamsEnd(tokens, end);
      continue;
    }
    depth = Math.max(0, depth + angleChange(leafText(tokens[end]), types || leafText(tokens[end - 1]) === '::', depth));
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

function closureParamsEnd(tokens: Token[], index: number): number {
  for (let end = index + 1; end < tokens.length; end++) if (leafText(tokens[end]) === '|') return end + 1;
  return tokens.length;
}

function transcribe(parts: Part[], bindings: Map<string, Binding>): Token[] {
  const out: Token[] = [];
  for (const part of parts) {
    switch (part.kind) {
      case 'token': {
        out.push({ ...part.token, fromRule: true });
        break;
      }
      case 'group': {
        const { open, close, spaced, closeSpaced } = part;
        out.push({ kind: 'group', open, close, tokens: transcribe(part.parts, bindings), spaced, closeSpaced });
        break;
      }
      case 'var': {
        out.push(...transcribeVar(part.name, bindings));
        break;
      }
      case 'rep': {
        out.push(...transcribeRepetition(part, bindings));
        break;
      }
    }
  }
  return stringified(
    out.flatMap((token, index) =>
      bareLiteral(token, out[index + 1]) || barePath(token, out[index + 1]) ? token.tokens : [token]
    )
  );
}

/**
 * Whether a literal variable's group can go: rustc keeps a literal one token, which parentheses imitate only before a
 * method call, a field, `?`, a call or an index (`$l.abs()` of `-3.5` is 3.5), and which a range pattern or a const
 * argument takes without them (`$lo..=$hi`, `S::<$n>`). The operator may come from another variable (`$n $dot pow(2)`).
 */
function bareLiteral(token: Token, next: Token | undefined): token is Token & { kind: 'group' } {
  if (token.kind !== 'group' || !token.literal) return false;
  if (next?.kind === 'group') return next.open === '{';
  return leafText(next) !== '.' && leafText(next) !== '?';
}

function transcribeRepetition(part: Part & { kind: 'rep' }, bindings: Map<string, Binding>): Token[] {
  const names = variablesIn(part.parts).filter((name) => bindings.get(name)?.kind === 'rep');
  if (names.length === 0) throw new MacroError('マクロの繰り返しの中に、繰り返す変数がありません。');
  const counts = names.map((name) => (bindings.get(name) as Binding & { kind: 'rep' }).rounds.length);
  if (counts.some((count) => count !== counts[0])) {
    throw new MacroError('マクロの繰り返しの中の変数の、繰り返す回数がそろっていません。');
  }
  const rounds: Token[][] = [];
  for (let round = 0; round < counts[0]; round++) {
    const scope = new Map(bindings);
    for (const name of names) {
      for (const [inner, binding] of (bindings.get(name) as Binding & { kind: 'rep' }).rounds[round]) {
        scope.set(inner, binding);
      }
    }
    rounds.push(transcribe(part.parts, scope));
  }
  return joinRounds(rounds, part.separator);
}

function joinRounds(rounds: Token[][], separator: string | undefined): Token[] {
  if (separator === undefined) return rounds.flat();
  // rustc prints a space around a separator other than `,` and `;` (`1 || 2`, `a :: b`), and after those.
  const spaced = separator !== ',' && separator !== ';';
  return rounds.flatMap((tokens, index) => {
    if (index === 0) return tokens;
    const [first, ...rest] = tokens;
    const leaf: Token = { kind: 'leaf', text: separator, type: separator, spaced };
    return first ? [leaf, { ...first, spaced: true }, ...rest] : [leaf];
  });
}

/**
 * Replaces each `stringify!(...)` in a transcription with the string literal of its tokens as written, so that an
 * `expr` variable shows without the parentheses its expansion keeps it in.
 */
function stringified(tokens: Token[]): Token[] {
  const out: Token[] = [];
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    const bang = tokens[index + 1];
    const args = tokens[index + 2];
    if (
      token.kind !== 'leaf' ||
      token.text !== 'stringify' ||
      bang?.kind !== 'leaf' ||
      bang.text !== '!' ||
      args?.kind !== 'group'
    ) {
      out.push(token);
      continue;
    }
    // A `std::` or `core::` before the macro's name goes with it.
    const path =
      out.at(-1)?.kind === 'leaf' &&
      (out.at(-1) as Token & { kind: 'leaf' }).text === '::' &&
      ['std', 'core'].includes((out.at(-2) as { text?: string } | undefined)?.text ?? '');
    const first = path ? (out.splice(-2)[0] as Token) : token;
    const text = writtenText(args.tokens)
      .replaceAll('\\', String.raw`\\`)
      .replaceAll('"', String.raw`\"`);
    out.push({ kind: 'leaf', text: `"${text}"`, type: 'string_literal', spaced: first.spaced });
    index += 2;
  }
  return out;
}

/**
 * The text of tokens as `stringify!` gives it: with the spaces the source has between them where `spacedAfter` keeps
 * them, and none inside `( )` and `[ ]`, as rustc prints tokens.
 */
function writtenText(tokens: Token[], top = true, tight = false): string {
  return tokens
    .map((token, index) => {
      const glued = (index === 0 && tight) || !spacedAfter(tokens[index - 1], token);
      const space = (index > 0 || !top) && token.spaced && !glued ? ' ' : '';
      return `${space}${token.kind === 'leaf' ? token.text : groupText(token, top && index === 0, tight && index === 0)}`;
    })
    .join('');
}

/** A group's text: its brackets and what is in them, which a variable's invisible group shows bare. */
function groupText(group: Token & { kind: 'group' }, first: boolean, tight: boolean): string {
  const bracket = group.open === '(' || group.open === '[';
  const inner = writtenText(group.tokens, group.invisible ? first : false, bracket || tight);
  if (group.invisible) return inner;
  return `${group.open}${inner}${group.closeSpaced && inner && !bracket ? ' ' : ''}${group.close}`;
}

/**
 * Whether rustc's token printing keeps a space that the source has between two tokens: not before `,` and `;`, not
 * around `.`, and not before the `(` of a name other than a keyword.
 */
export function spacedAfter(previous: Token | undefined, token: Token): boolean {
  if (leafText(previous) === '.') return false;
  if (token.kind === 'leaf') return token.text !== ',' && token.text !== ';' && token.text !== '.';
  if (token.open !== '(' || previous?.kind !== 'leaf') return true;
  return spacedBeforeParen(previous.text);
}

/** Whether rustc's token printing keeps a source space between a token and a `(` after it. */
export function spacedBeforeParen(previous: string): boolean {
  return !/^[\p{L}_]/u.test(previous) || SPACED_BEFORE_PARENS.has(previous);
}

/** The keywords after which rustc keeps a space before `(`: all of edition 2024's but `fn`, `pub` and `Self`. */
const SPACED_BEFORE_PARENS = new Set(
  '_ abstract as async await become box break const continue crate do dyn else enum extern false final for gen if impl in let loop macro match mod move mut override priv ref return self static struct super trait true try type typeof unsafe unsized use virtual where while yield'.split(
    ' '
  )
);

function transcribeVar(name: string, bindings: Map<string, Binding>): Token[] {
  if (name === 'crate') return [{ kind: 'leaf', text: 'crate', type: 'crate' }];
  const binding = bindings.get(name);
  if (!binding) return [{ kind: 'leaf', text: `$${name}`, type: 'metavariable' }];
  if (binding.kind === 'rep') throw new MacroError(`マクロの変数 $${name} は、$( ... ) の中で使ってください。`);
  // An expression is one operand where it lands, as rustc keeps it one node: `$x * 2` of `1 + 1` is 4.
  if (binding.fragment === 'expr' || binding.fragment === 'expr_2021') {
    return [{ kind: 'group', open: '(', close: ')', tokens: binding.tokens, invisible: true }];
  }
  if (binding.fragment === 'literal') {
    return [{ kind: 'group', open: '(', close: ')', tokens: binding.tokens, invisible: true, literal: true }];
  }
  // A type stays one type, which binds no operator and takes no more segments (`&$t` of `dyn A + B`, `$t::MAX`).
  if (binding.fragment === 'ty' || binding.fragment === 'path') {
    // A plain path may stand bare, but a type heads no expression (`$t(5)`, `$t { x: 3 }`), so it stays grouped there.
    const path = binding.fragment === 'path' || (isPlainPathType(binding.tokens) && 'type');
    return [{ kind: 'group', open: '(', close: ')', tokens: binding.tokens, invisible: true, ...(path && { path }) }];
  }
  // A statement stays one statement whatever follows it, as rustc keeps it one node: `$a $b` of `let x = 5` and `x`.
  if (binding.fragment === 'stmt' && !endsStatement(binding.tokens)) {
    return [...binding.tokens, { kind: 'leaf', text: ';', type: ';' }];
  }
  return binding.tokens;
}

/**
 * Whether a statement needs no `;` after it: an empty one, one ending in `;`, or a block-like one ending in its block
 * (`if c { .. }`, `loop { .. }`, an item), unlike an expression ending in a struct literal (`x = S { .. }`).
 */
function endsStatement(tokens: Token[]): boolean {
  const last = tokens.at(-1);
  if (last === undefined || leafText(last) === ';') return true;
  if (last.kind !== 'group' || last.open !== '{') return false;
  const first = tokens[0];
  const label = first.kind === 'leaf' && first.type === 'lifetime' && leafText(tokens[1]) === ':';
  return (first.kind === 'group' && first.open === '{') || label || BLOCK_LIKE.has(leafText(first) ?? '');
}

/** The words a statement that ends in its own block starts with. */
const BLOCK_LIKE = new Set(
  'if match loop while for unsafe # pub fn struct enum union impl trait mod macro_rules'.split(' ')
);

/** Where a token of a macro's expansion starts in its text, and where the program has it. */
export interface TokenPlace {
  offset: number;
  at: Span;
}

/**
 * The source text of tokens, on one line. An `expr` variable's parentheses carry a mark, which keeps them invisible
 * to `stringify!` when the text reaches another macro. `places` gets where in the text (from `base`) each token that
 * has a place in the program starts, in order.
 */
export function tokenText(tokens: Token[], inGroup = false, places?: TokenPlace[], base = 0): string {
  let text = '';
  for (const token of tokens) {
    // The spaces the source had stay, which `stringify!` shows (after a group's opening too), and two words never run
    // together.
    const head = token.kind === 'leaf' ? token.text : token.open;
    const apart = token.spaced || (/[\w'"]$/.test(text) && /^[\w'"]/.test(head));
    if ((text || inGroup) && apart) text += ' ';
    text += tokenPart(token, places, base + text.length);
  }
  return text;
}

function tokenPart(token: Token, places: TokenPlace[] | undefined, start: number): string {
  if (token.kind === 'leaf') {
    if (token.at) places?.push({ offset: start, at: token.at });
    return token.text;
  }
  const open = `${token.open}${token.invisible ? (token.path === 'type' ? TYPE_MARK : EXPR_MARK) : ''}`;
  return `${open}${tokenText(token.tokens, true, places, start + open.length)}${token.closeSpaced ? ' ' : ''}${token.close}`;
}

const EXPR_MARK = '/*expr*/';
export const TYPE_MARK = '/*ty*/';
/** The marks of a variable's invisible parentheses, which keep what `group` reads of them when its text is read again. */
const MARKS = new Map<string, { invisible: true; path?: 'type' }>([
  [EXPR_MARK, { invisible: true }],
  [TYPE_MARK, { invisible: true, path: 'type' }],
]);
