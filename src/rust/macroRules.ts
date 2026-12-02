import type { Node } from '@willbooster/web-tree-sitter';

import type { ExecutionBudget } from '../interpreter/limits';
import type { Span } from './ast';
import {
  INNER_ATTRIBUTE_PLACE,
  isDocComment,
  isInnerDocComment,
  rejectAttributeDocComments,
} from './convertAttributes';
import { escapeDebug } from './fmt';
import { checkLocalAmbiguity, matchFragment } from './macroFragments';
import { hygienic, leafText } from './macroHygiene';
import {
  barePath,
  barePathTokens,
  endsStatement,
  isPlainPathType,
  mergedLifetime,
  PATH_BODY_MARK,
  startsWordOrQuote,
} from './macroItems';
import { chargeTokens } from './macroStringify';

export interface TokenOrigin extends Span {
  fromRule?: true;
  marker?: true;
  fragment?: { kind: string };
  /** The literal with hygienic format captures, used only if the resolved macro consumes it as a format string. */
  formatText?: string;
}

/**
 * A token of a macro's input or rules: a single token, or a group in delimiters with the tokens inside. `spaced` tells
 * whether the source has a space before it (before the closing delimiter, for `closeSpaced`), which `stringify!` keeps.
 * `at` is where a token written in the program stands.
 */
export type Token =
  | {
      kind: 'leaf';
      text: string;
      type: string;
      spaced?: boolean;
      fromRule?: true;
      at?: TokenOrigin;
      variableName?: string;
    }
  | {
      kind: 'group';
      at?: TokenOrigin;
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

type LeafToken = Extract<Token, { kind: 'leaf' }>;

export type Part =
  | { kind: 'token'; token: Token & { kind: 'leaf' } }
  | { kind: 'group'; open: string; close: string; parts: Part[]; spaced?: boolean; closeSpaced?: boolean }
  | { kind: 'var'; name: string; fragment: string | undefined }
  | { kind: 'rep'; parts: Part[]; separator: string | undefined; op: '*' | '+' | '?' };

export interface MacroRule {
  matcher: Part[];
  transcriber: Part[];
}

type CheckFragment = (fragment: string, tokens: Token[]) => boolean;

type Binding = { kind: 'one'; tokens: Token[]; fragment: string } | { kind: 'rep'; rounds: Map<string, Binding>[] };

export class MacroError extends Error {}

const LEAF_TYPES = new Set(['string_literal', 'raw_string_literal', 'char_literal', 'lifetime', 'metavariable']);

export function isStringLiteral(type: string): boolean {
  return type === 'string_literal' || type === 'raw_string_literal';
}
const CLOSERS: Record<string, string> = { '(': ')', '[': ']', '{': '}' };

const DOC_ATTRIBUTE_BODY = [
  ['[', '['],
  ['doc', 'identifier'],
  ['=', '='],
] as const;

/** The tokens of a token tree, inside its outer delimiters, grouped by the delimiters within. */
// code-gauge-allow functionCognitiveComplexity -- Recovers lifetimes and repetition separators that tree-sitter splits or leaves out.
export function tokensOf(tree: Node, spanOf?: (node: Node) => TokenOrigin | undefined): Token[] {
  rejectAttributeDocComments(tree);
  const leaves: (Token & { kind: 'leaf' })[] = [];
  let lastEnd: number | undefined;
  const push = (text: string, type: string, start: number, end: number, at?: TokenOrigin): LeafToken => {
    const leaf: LeafToken = { kind: 'leaf', text, type, spaced: lastEnd !== undefined && start > lastEnd, at };
    leaves.push(leaf);
    lastEnd = end;
    return leaf;
  };
  const visit = (node: Node): void => {
    if (node.type === 'line_comment' || node.type === 'block_comment') {
      collectComment(node, leaves, push, spanOf);
      return;
    }
    if (node.childCount === 0 || LEAF_TYPES.has(node.type) || node.type.endsWith('_literal')) {
      if (mergedLifetime(leaves, node, lastEnd)) lastEnd = node.endIndex;
      else recoverVariableName(push(node.text, node.type, node.startIndex, node.endIndex, spanOf?.(node)), node);
      return;
    }
    let end = node.startIndex;
    for (const child of node.children) {
      if (node.type.startsWith('token_repetition')) pushSeparator(node, end, child.startIndex, push);
      visit(child);
      end = child.endIndex;
    }
  };
  visit(tree);
  const [grouped] = group(leaves, 0);
  const outer = grouped[0];
  return outer?.kind === 'group' ? outer.tokens : grouped;
}

function recoverVariableName(leaf: LeafToken, node: Node): void {
  const last = node.type === 'metavariable' && node.lastChild;
  if (last) leaf.variableName = trimRustWhitespace(node.text.slice(last.endIndex - node.startIndex));
}

// Tree-sitter omits the separator from a repetition's children.
function pushSeparator(
  node: Node,
  end: number,
  next: number,
  push: (text: string, type: string, start: number, end: number) => void
): void {
  const separator = trimRustWhitespace(node.text.slice(end - node.startIndex, next - node.startIndex));
  if (!separator) return;
  const start = node.startIndex + node.text.indexOf(separator, end - node.startIndex);
  push(separator, separator, start, start + separator.length);
}

function trimRustWhitespace(text: string): string {
  return text.replaceAll(/^\p{Pattern_White_Space}+|\p{Pattern_White_Space}+$/gu, '');
}

function collectComment(
  node: Node,
  leaves: (Token & { kind: 'leaf' })[],
  push: (text: string, type: string, start: number, end: number, at?: TokenOrigin) => void,
  spanOf?: (node: Node) => TokenOrigin | undefined
): void {
  if (node.text === EMPTY_VIS) {
    const at = spanOf?.(node);
    if (at?.fragment?.kind === 'vis') push(EMPTY_VIS, 'block_comment', node.startIndex, node.endIndex, at);
    return;
  }
  if (MARKS.has(node.text) || node.text === PATH_BODY_MARK) {
    const at = spanOf?.(node);
    if (at?.marker) leaves.push({ kind: 'leaf', text: node.text, type: 'block_comment', at });
    return;
  }
  if (!isDocComment(node)) return;
  const { startIndex: start, endIndex: end } = node;
  const origin = spanOf?.(node);
  push('#', '#', start, start, origin);
  if (isInnerDocComment(node)) push('!', '!', start, start, origin);
  for (const [text, type] of DOC_ATTRIBUTE_BODY) push(text, type, start, start, origin);
  const doc = node.type === 'line_comment' ? node.text.slice(3).replace(/\r?\n$/, '') : node.text.slice(3, -2);
  push(`"${escapeDebug(doc.replaceAll('\r\n', '\n'), false)}"`, 'string_literal', start, end, origin);
  push(']', ']', end, end, origin);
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
        at: leaf.at,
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
  return readParts(tokens, matcher ? new Set() : undefined);
}

function readParts(tokens: Token[], bindings: Set<string> | undefined): Part[] {
  const parts: Part[] = [];
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    const next = tokens[index + 1];
    let read: [Part, number];
    if (token.kind === 'group') {
      const { open, close, spaced, closeSpaced } = token;
      read = [{ kind: 'group', open, close, parts: readParts(token.tokens, bindings), spaced, closeSpaced }, index];
    } else if (token.type === 'metavariable') {
      read = parseVar(tokens, index, bindings);
    } else if (token.text === '$' && next?.kind === 'group' && next.open === '(') {
      read = parseRepetition(tokens, index, bindings);
    } else {
      read = [{ kind: 'token', token }, index];
    }
    parts.push(read[0]);
    index = read[1];
  }
  return parts;
}

/** `$x:expr` in a matcher, or `$x` in a transcriber, and the index of its last token. */
function parseVar(tokens: Token[], index: number, bindings: Set<string> | undefined): [Part, number] {
  const token = tokens[index] as LeafToken;
  const spelling = token.variableName ?? trimRustWhitespace(token.text.slice(1));
  const name = (spelling.startsWith('r#') ? spelling.slice(2) : spelling).normalize('NFC');
  if (!bindings || name === 'crate') return [{ kind: 'var', name, fragment: undefined }, index];
  const colon = tokens[index + 1];
  const fragment = tokens[index + 2];
  if (colon?.kind !== 'leaf' || colon.text !== ':' || fragment?.kind !== 'leaf') {
    throw new MacroError(`マクロの規則の $${name} には、:expr のように種類を書いてください。`);
  }
  if (!FRAGMENTS.has(fragment.text)) throw new MacroError(`マクロの変数の種類 ${fragment.text} はありません。`);
  if (bindings.has(name)) throw new MacroError(`マクロのパターンで $${name} が2回束縛されています。`);
  bindings.add(name);
  return [{ kind: 'var', name, fragment: fragment.text }, index + 2];
}

/** A repetition with its separator and operator, and the index of its last token. */
function parseRepetition(tokens: Token[], index: number, bindings: Set<string> | undefined): [Part, number] {
  const inner = readParts((tokens[index + 1] as Token & { kind: 'group' }).tokens, bindings);
  if (bindings && inner.length === 0)
    throw new MacroError('マクロの繰り返し $( ... ) の中が空で、何にも一致しません。');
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
  if (op.text === '?' && separator !== undefined) {
    throw new MacroError('マクロの ? による繰り返しには区切り記号を書けません。');
  }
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

interface ExpansionContext {
  name: string;
  alias: (name: string) => string;
  check: CheckFragment;
  budget?: ExecutionBudget;
}

/**
 * Expands an invocation with the first rule whose matcher matches its tokens, giving the tokens of the result; the
 * rule's own variables take the number of the expansion in the program.
 */
export function expand(rules: MacroRule[], input: Token[], context: ExpansionContext): Token[] {
  const { name, alias, budget } = context;
  for (const rule of rules) {
    budget?.spend();
    const bindings = new Map<string, Binding>();
    if (matchParts(rule.matcher, input, 0, bindings, context) === input.length) {
      const output = transcribe(rule.transcriber, bindings, budget);
      if (output.some((token, index) => leafText(token) === '#' && leafText(output[index + 1]) === '!')) {
        throw new MacroError(INNER_ATTRIBUTE_PLACE);
      }
      return hygienic(output, alias, budget);
    }
  }
  throw new MacroError(`マクロ ${name}! の規則に、この書き方に合うものがありません。`);
}

/** Matches parts against tokens from `start`, binding variables, and gives the position after them, or -1. */
function matchParts(
  parts: Part[],
  tokens: Token[],
  start: number,
  bindings: Map<string, Binding>,
  context: ExpansionContext
): number {
  let position = start;
  for (let index = 0; index < parts.length; index++) {
    context.budget?.spend();
    position = matchPart(parts, index, tokens, position, bindings, context);
    if (position < 0) return -1;
  }
  return position;
}

function matchPart(
  parts: Part[],
  index: number,
  tokens: Token[],
  position: number,
  bindings: Map<string, Binding>,
  context: ExpansionContext
): number {
  const part = parts[index];
  const following = parts[index + 1];
  const token = tokens[position];
  if (token?.kind === 'leaf') context.budget?.spend(token.text.length);
  switch (part.kind) {
    case 'token': {
      return token?.kind === 'leaf' && !token.at?.fragment && token.text === part.token.text ? position + 1 : -1;
    }
    case 'group': {
      if (token?.kind !== 'group' || token.at?.fragment || token.open !== part.open) return -1;
      return matchParts(part.parts, token.tokens, 0, bindings, context) === token.tokens.length ? position + 1 : -1;
    }
    case 'var': {
      return matchVariable(part, following, tokens, position, bindings, context);
    }
    case 'rep': {
      const suffix = index + 2 === parts.length ? trailingSeparator(following, part.separator) : undefined;
      return matchRepetition(part, suffix ?? following, tokens, position, bindings, context);
    }
  }
}

function matchVariable(
  part: Part & { kind: 'var' },
  following: Part | undefined,
  tokens: Token[],
  position: number,
  bindings: Map<string, Binding>,
  context: ExpansionContext
): number {
  const fragment = part.fragment ?? 'tt';
  const end = matchFragment(fragment, tokens, position, following, context.budget);
  if (end < 0) return -1;
  context.budget?.spend(end - position);
  const captured = tokens.slice(position, end);
  chargeTokens(captured, context.budget);
  if (!context.check(fragment, captured)) return -1;
  if (fragment === 'vis' && captured.length === 0) {
    const at = tokens[position]?.at;
    if (!at) return -1;
    captured.push({ kind: 'leaf', text: EMPTY_VIS, type: 'block_comment', at });
  }
  bindings.set(part.name, { kind: 'one', tokens: captured, fragment });
  return end;
}

function trailingSeparator(following: Part, separator: string | undefined): string | undefined {
  if (following.kind !== 'rep' || following.op !== '?' || following.parts.length !== 1) return;
  const [head] = following.parts;
  if (head.kind === 'token' && head.token.text === separator) return separator;
}

// code-gauge-allow functionCognitiveComplexity -- Follows the macro_rules repetition matcher of rustc.
function matchRepetition(
  part: Part & { kind: 'rep' },
  following: Part | string | undefined,
  tokens: Token[],
  start: number,
  bindings: Map<string, Binding>,
  context: ExpansionContext
): number {
  const rounds: Map<string, Binding>[] = [];
  let position = start;
  for (;;) {
    context.budget?.spend();
    if (part.op !== '+' || rounds.length > 0) {
      const next = rounds.length > 0 && part.separator !== undefined ? part.separator : part.parts[0];
      checkLocalAmbiguity(next, following, tokens[position], context.budget);
    }
    let cursor = position;
    if (rounds.length > 0 && part.separator !== undefined) {
      const separator = tokens[cursor];
      if (separator?.kind !== 'leaf' || separator.at?.fragment || separator.text !== part.separator) break;
      cursor++;
    }
    const round = new Map<string, Binding>();
    const end = matchParts(part.parts, tokens, cursor, round, context);
    if (end < 0 || end === cursor) break;
    rounds.push(round);
    position = end;
    if (part.op === '?') break;
  }
  if (part.op === '+' && rounds.length === 0) return -1;
  for (const name of variablesIn(part.parts, context.budget)) bindings.set(name, { kind: 'rep', rounds });
  return position;
}

function variablesIn(parts: Part[], budget?: ExecutionBudget): string[] {
  const names: string[] = [];
  const visit = (group: Part[]): void => {
    budget?.spend(1 + group.length);
    for (const part of group) {
      if (part.kind === 'var') names.push(part.name);
      else if (part.kind === 'group' || part.kind === 'rep') visit(part.parts);
    }
  };
  visit(parts);
  return names;
}

function transcribe(parts: Part[], bindings: Map<string, Binding>, budget?: ExecutionBudget): Token[] {
  const out: Token[] = [];
  for (const part of parts) {
    budget?.spend(part.kind === 'token' ? 1 + part.token.text.length : 1);
    switch (part.kind) {
      case 'token': {
        out.push({ ...part.token, fromRule: true });
        break;
      }
      case 'group': {
        const { open, close, spaced, closeSpaced } = part;
        out.push({ kind: 'group', open, close, tokens: transcribe(part.parts, bindings, budget), spaced, closeSpaced });
        break;
      }
      case 'var': {
        for (const token of transcribeVar(part.name, bindings, budget)) out.push(token);
        break;
      }
      case 'rep': {
        for (const token of transcribeRepetition(part, bindings, budget)) out.push(token);
        break;
      }
    }
  }
  return out.flatMap(ungroupFragment);
}

function ungroupFragment(token: Token, index: number, tokens: Token[]): Token[] {
  const next = tokens[index + 1];
  const bare = bareLiteral(token, next)
    ? token.tokens
    : barePath(token, next)
      ? barePathTokens(token, next)
      : undefined;
  if (!bare) return [token];
  return token.at?.fragment ? markFragment(bare, token.at.fragment, token.at) : bare;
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

function transcribeRepetition(
  part: Part & { kind: 'rep' },
  bindings: Map<string, Binding>,
  budget?: ExecutionBudget
): Token[] {
  const names = variablesIn(part.parts, budget).filter((name) => bindings.get(name)?.kind === 'rep');
  if (names.length === 0) throw new MacroError('マクロの繰り返しの中に、繰り返す変数がありません。');
  const counts = names.map((name) => (bindings.get(name) as Binding & { kind: 'rep' }).rounds.length);
  if (counts.some((count) => count !== counts[0])) {
    throw new MacroError('マクロの繰り返しの中の変数の、繰り返す回数がそろっていません。');
  }
  const count = counts[0];
  if (count === 0 && part.op === '+') {
    throw new MacroError('マクロの展開で + を使う繰り返しは、少なくとも一回必要です。');
  }
  const rounds: Token[][] = [];
  for (let round = 0; round < count; round++) {
    budget?.spend(1 + bindings.size + (part.separator?.length ?? 0));
    const scope = new Map(bindings);
    for (const name of names) {
      for (const [inner, binding] of (bindings.get(name) as Binding & { kind: 'rep' }).rounds[round]) {
        scope.set(inner, binding);
      }
    }
    rounds.push(transcribe(part.parts, scope, budget));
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

function transcribeVar(name: string, bindings: Map<string, Binding>, budget?: ExecutionBudget): Token[] {
  if (name === 'crate') return [{ kind: 'leaf', text: 'crate', type: 'crate' }];
  const binding = bindings.get(name);
  if (!binding) return [{ kind: 'leaf', text: `$${name}`, type: 'metavariable' }];
  if (binding.kind === 'rep') throw new MacroError(`マクロの変数 $${name} は、$( ... ) の中で使ってください。`);
  chargeTokens(binding.tokens, budget);
  const first = binding.tokens[0]?.at;
  const inherited = binding.fragment === 'tt' ? first?.fragment : undefined;
  const transparent = ['tt', 'ident', 'lifetime'].includes(binding.fragment);
  if (transparent && !inherited) return binding.tokens;
  const tokens = fragmentTokens(binding);
  return first ? markFragment(tokens, { kind: inherited?.kind ?? binding.fragment }, first) : tokens;
}

function markFragment(tokens: Token[], fragment: { kind: string }, fallback: TokenOrigin): Token[] {
  return tokens.map((token) => ({ ...token, at: { ...(token.at ?? fallback), fragment } }));
}

function fragmentTokens(binding: Extract<Binding, { kind: 'one' }>): Token[] {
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

/** Where a token of a macro's expansion starts in its text, and where the program has it. */
export interface TokenPlace {
  offset: number;
  at: TokenOrigin;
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
    const apart = token.spaced || (/[\p{XID_Continue}'"]$/u.test(text.slice(-2)) && startsWordOrQuote(head));
    if ((text || inGroup) && apart) text += ' ';
    text += tokenPart(token, places, base + text.length);
  }
  return text;
}

function tokenPart(token: Token, places: TokenPlace[] | undefined, start: number): string {
  if (token.kind === 'leaf') {
    if (token.at) places?.push({ offset: start, at: token.fromRule ? { ...token.at, fromRule: true } : token.at });
    return token.text;
  }
  if (token.at?.fragment) places?.push({ offset: start, at: token.at });
  const marker = token.invisible ? (token.path === 'type' ? TYPE_MARK : EXPR_MARK) : '';
  if (marker && token.at) places?.push({ offset: start + token.open.length, at: { ...token.at, marker: true } });
  const open = token.open + marker;
  return `${open}${tokenText(token.tokens, true, places, start + open.length)}${token.closeSpaced ? ' ' : ''}${token.close}`;
}

const EMPTY_VIS = '/*vis*/';
const EXPR_MARK = '/*expr*/';
export const TYPE_MARK = '/*ty*/';
/** The marks of a variable's invisible parentheses, which keep what `group` reads of them when its text is read again. */
const MARKS = new Map<string, { invisible: true; path?: 'type' }>([
  [EXPR_MARK, { invisible: true }],
  [TYPE_MARK, { invisible: true, path: 'type' }],
]);
