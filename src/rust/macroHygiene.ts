import type { ExecutionBudget } from '../interpreter/limits';
import { nextAngleDepth, startsWordOrQuote } from './macroItems';
import { isStringLiteral, type Token } from './macroRules';

/**
 * Renames the variables that a rule's own `let`, `for`, `match` arms, and closure parameters introduce, where they are
 * in scope, so that they neither see nor hide the caller's variables of the same name, as rustc's hygiene keeps them
 * apart.
 */
export function hygienic(tokens: Token[], alias: (name: string) => string, budget?: ExecutionBudget): Token[] {
  return renamed(tokens, new Map(), { alias, budget });
}

interface Hygiene {
  budget?: ExecutionBudget;
  alias: (name: string) => string;
}

/** How many of the rule's own bindings of each name are in scope at a point of its code. */
type Visible = Map<string, number>;

/** The names a pattern of the rule binds, in scope from token `from` up to (not including) token `to` of a list. */
interface Binding {
  names: string[];
  from: number;
  to: number;
}

type GuardLets = Map<number, Pick<Binding, 'from' | 'to'>>;

/** Where the variables of the rule's own patterns are in scope in a list of tokens, and which `{ }` groups hold arms. */
function bindingsIn(
  tokens: Token[],
  inMatch: boolean,
  budget?: ExecutionBudget
): { bindings: Binding[]; matchBodies: Set<number> } {
  const guardLets: GuardLets = new Map();
  const bindings = inMatch ? armBindings(tokens, guardLets, budget) : [];
  const matchBodies = new Set<number>();
  const closers = new Set<number>();
  for (const [index, token] of tokens.entries()) {
    if (token.kind !== 'leaf' || !token.fromRule || closers.has(index)) continue;
    if (token.text === 'let') bindings.push(...letBindings(tokens, index, guardLets.get(index), budget));
    else if (token.text === 'for') bindings.push(...forBindings(tokens, index, budget));
    else if (token.text === 'match') {
      const body = conditionEnd(tokens, index, false, budget);
      if (body !== undefined) matchBodies.add(body);
    } else if (token.text === '|' && opensClosure(tokens, 0, index, budget)) {
      const close = patternEnd(tokens, index + 1, ['|'], budget);
      closers.add(close);
      bindings.push(...closureBindings(tokens, index, close, budget));
    }
  }
  return { bindings, matchBodies };
}

/**
 * A `let`'s names: in its pattern, then after its `;` for a statement; for a condition (`if let`, `while let`, a let
 * chain), from the end of its scrutinee through the body. Its own initializer does not see them
 * (`let double = double(x);` calls the function).
 */
function letBindings(
  tokens: Token[],
  index: number,
  guard: Pick<Binding, 'from' | 'to'> | undefined,
  budget?: ExecutionBudget
): Binding[] {
  const patternStop = patternEnd(tokens, index + 1, ['=', ':', 'else', ';'], budget);
  const names = patternNames(tokens.slice(index + 1, patternStop), budget);
  const pattern = { names, from: index + 1, to: patternStop };
  if (guard) return [pattern, { names, ...guard }];
  if (!['if', 'while', '&&'].includes(leafText(tokens[index - 1]) ?? '')) {
    return [pattern, { names, from: patternEnd(tokens, index + 1, [';'], budget), to: tokens.length }];
  }
  const scrutineeEnd = conditionEnd(tokens, patternStop, true, budget);
  if (scrutineeEnd === undefined) return [pattern];
  const body = isBrace(tokens[scrutineeEnd])
    ? scrutineeEnd
    : (conditionEnd(tokens, scrutineeEnd, false, budget) ?? tokens.length - 1);
  return [pattern, { names, from: scrutineeEnd, to: body + 1 }];
}

/**
 * Where an expression after `=`, `&&`, `in` or `match` at `start` ends: at a `&&` of a let chain (when `atChain`) or
 * the body's `{`. A `{ }` after `else` or an operator (`=`, `&&`, `==`, `+`, ...) is an operand of the condition, and
 * one after `if`, `match`, `while`, `for`, `loop` or `unsafe` closes that expression, so neither is the body's.
 */
function conditionEnd(
  tokens: Token[],
  start: number,
  atChain: boolean,
  budget?: ExecutionBudget,
  armArrow?: number
): number | undefined {
  let open = 0;
  for (let at = start + 1; at < (armArrow ?? tokens.length); at++) {
    budget?.spend();
    const text = leafText(tokens[at]);
    if (isBrace(tokens[at])) {
      const beforeBody = open > 0 || armArrow === undefined;
      if (conditionOperand(tokens, start + 1, at, beforeBody, budget)) continue;
      if (open > 0) open--;
      else if (armArrow === undefined) return at;
    } else if (opensBlockHeader(tokens, at, text)) {
      open++;
    } else if (atChain && text === '&&' && open === 0) {
      return at;
    }
  }
  return undefined;
}

function conditionOperand(
  tokens: Token[],
  start: number,
  at: number,
  beforeBody: boolean,
  budget?: ExecutionBudget
): boolean {
  if (beforeBody && leafText(tokens[at - 1]) === '..') return false;
  return startsOperand(tokens, start, at, budget);
}

export function startsOperand(tokens: Token[], start: number, index: number, budget?: ExecutionBudget): boolean {
  if (index === start) return true;
  const previous = index - 1;
  const text = leafText(tokens[previous]);
  if (text === undefined) return false;
  if ((text === '>' || text === '>>') && turbofishStart(tokens, previous, budget) !== previous) return false;
  return (
    OPERAND_PREFIXES.has(text) ||
    followsBreakLabel(tokens, previous) ||
    (!startsWordOrQuote(text) && ![')', ']', '?'].includes(text))
  );
}

const OPERAND_PREFIXES = new Set([
  'else',
  'const',
  'mut',
  'async',
  'move',
  'if',
  'while',
  'match',
  'in',
  'break',
  'return',
]);
const SCRUTINEE_BLOCK_WORDS = new Set(['if', 'match', 'while', 'for', 'loop', 'unsafe']);

function opensBlockHeader(tokens: Token[], at: number, word: string | undefined): boolean {
  return word !== undefined && SCRUTINEE_BLOCK_WORDS.has(word) && !(word === 'for' && hasForLifetimes(tokens, at));
}

function hasForLifetimes(tokens: Token[], at: number): boolean {
  const first = tokens[at + 2];
  return leafText(tokens[at + 1]) === '<' && first?.kind === 'leaf' && first.type === 'lifetime';
}

/** A `for`'s names: in its pattern and its body, not in what it iterates. */
function forBindings(tokens: Token[], index: number, budget?: ExecutionBudget): Binding[] {
  // A `for` is no loop in `impl Trait for Type` or the `for<'a>` of a bound.
  if (hasForLifetimes(tokens, index) || implFor(tokens, index, budget)) return [];
  const inIndex = patternEnd(tokens, index + 1, ['in', ';'], budget);
  if (leafText(tokens[inIndex]) !== 'in') return [];
  const names = patternNames(tokens.slice(index + 1, inIndex), budget);
  const body = conditionEnd(tokens, inIndex, false, budget);
  const pattern = { names, from: index + 1, to: inIndex };
  return body === undefined ? [pattern] : [pattern, { names, from: body, to: body + 1 }];
}

/** Whether a `for` is that of an `impl Trait for Type` header: an `impl` before it in the same item. */
function implFor(tokens: Token[], index: number, budget?: ExecutionBudget): boolean {
  for (let at = index - 1; at >= 0; at--) {
    budget?.spend();
    const token = tokens[at];
    if (leafText(token) === 'impl') return true;
    if (leafText(token) === ';' || (token.kind === 'group' && token.open === '{')) return false;
  }
  return false;
}

/**
 * A closure's parameters: in the parameter list and the body, an expression up to `,` or `;`, even one that starts with
 * a block (`|x| {x} + x`), unlike a match arm's body, which a block ends.
 */
function closureBindings(tokens: Token[], open: number, close: number, budget?: ExecutionBudget): Binding[] {
  const names = new Set<string>();
  addParamBinders(tokens.slice(open + 1, close), names, budget);
  const end = patternEnd(tokens, close + 1, [',', ';'], budget);
  return [{ names: [...names], from: open + 1, to: end }];
}

/** The names each arm of a `match` body binds, in scope in its pattern, guard, and body. */
function armBindings(tokens: Token[], guardLets: GuardLets, budget?: ExecutionBudget): Binding[] {
  const bindings: Binding[] = [];
  let start = 0;
  while (start < tokens.length) {
    const arrow = patternEnd(tokens, start, ['=>'], budget);
    const guard = patternEnd(tokens, start, ['if'], budget, arrow);
    const names = patternNames(tokens.slice(start, guard), budget);
    const end = armBodyEnd(tokens, arrow + 1, budget);
    bindings.push({ names, from: start, to: end });
    for (let operand = guard + 1; operand < arrow;) {
      const next = conditionEnd(tokens, operand - 1, true, budget, arrow) ?? arrow;
      if (leafText(tokens[operand]) === 'let') guardLets.set(operand, { from: next, to: end });
      operand = next + 1;
    }
    start = leafText(tokens[end]) === ',' ? end + 1 : end;
  }
  return bindings;
}

function armBodyEnd(tokens: Token[], start: number, budget?: ExecutionBudget): number {
  const labeled = leafText(tokens[start])?.startsWith("'") && leafText(tokens[start + 1]) === ':';
  let at = labeled ? start + 2 : start;
  let word = leafText(tokens[at]);
  let block = armBlock(tokens, at, word, budget);
  while (block !== undefined && word === 'if' && leafText(tokens[block + 1]) === 'else') {
    at = block + 2;
    word = leafText(tokens[at]);
    block = word === 'if' ? conditionEnd(tokens, at, false, budget) : at;
  }
  if (block !== undefined && !['.', '?'].includes(leafText(tokens[block + 1]) ?? '')) return block + 1;
  return patternEnd(tokens, start, [','], budget);
}

function armBlock(tokens: Token[], at: number, word: string | undefined, budget?: ExecutionBudget): number | undefined {
  if (isBrace(tokens[at])) return at;
  if (word === 'async' && leafText(tokens[at + 1]) === 'move') at++;
  if (word && ['loop', 'unsafe', 'async', 'const'].includes(word)) return isBrace(tokens[at + 1]) ? at + 1 : undefined;
  if (opensBlockHeader(tokens, at, word)) return conditionEnd(tokens, at, false, budget);
}

function patternNames(tokens: Token[], budget?: ExecutionBudget): string[] {
  const names = new Set<string>();
  addPatternBinders(tokens, names, budget);
  return [...names];
}

function isBrace(token: Token | undefined): boolean {
  return token?.kind === 'group' && token.open === '{';
}

/** Where a pattern starting at `start` ends: at the first of `stops` outside its groups, or at the end. */
function patternEnd(
  tokens: Token[],
  start: number,
  stops: string[],
  budget?: ExecutionBudget,
  limit = tokens.length
): number {
  for (let index = start; index < limit; index++) {
    budget?.spend();
    if (stops.includes(leafText(tokens[index]) ?? '')) return index;
  }
  return limit;
}

/** The variables a closure's parameters bind: each one's pattern, up to its type (`x: i32`, `m: HashMap<K, V>`). */
function addParamBinders(params: Token[], binders: Set<string>, budget?: ExecutionBudget): void {
  let pattern: Token[] = [];
  let inType = false;
  let depth = 0;
  budget?.spend(params.length);
  for (const token of [...params, undefined]) {
    const text = leafText(token);
    if (token === undefined || (text === ',' && depth === 0)) {
      addPatternBinders(pattern, binders, budget);
      [pattern, inType] = [[], false];
    } else if (inType) depth = nextAngleDepth(text, depth);
    else if (text === ':') inType = true;
    else pattern.push(token);
  }
}

function identifierName(token: Extract<Token, { kind: 'leaf' }>): string | undefined {
  if (token.type !== 'identifier' && token.type !== 'type_identifier' && token.type !== 'primitive_type') return;
  return token.text === '_' ? undefined : token.text.replace(/^r#/, '');
}

/** Candidate names in a rule's pattern. The checker resolves constants and unit constructors in the item namespace. */
function addPatternBinders(tokens: Token[], binders: Set<string>, budget?: ExecutionBudget): void {
  for (const [index, token] of tokens.entries()) {
    budget?.spend(token.kind === 'leaf' ? 1 + token.text.length : 1);
    if (token.kind === 'group') {
      addPatternBinders(token.tokens, binders, budget);
      continue;
    }
    const after = leafText(tokens[index + 1]);
    const before = leafText(tokens[index - 1]);
    if (after === '(' || after === '::' || after === '{' || after === '!' || after === ':' || before === '::') continue;
    if (tokens[index + 1]?.kind === 'group' && (tokens[index + 1] as { open: string }).open !== '[') continue;
    const name = identifierName(token);
    if (name && token.fromRule) binders.add(name);
  }
}

function renamed(tokens: Token[], outer: Visible, hygiene: Hygiene, inMatch = false): Token[] {
  hygiene.budget?.spend(outer.size + tokens.length);
  const visible = new Map(outer);
  const { bindings, matchBodies } = bindingsIn(tokens, inMatch, hygiene.budget);
  const changes = scopeChanges(bindings, hygiene.budget);
  const out: Token[] = [];
  for (const [index, token] of tokens.entries()) {
    for (const { name, delta } of changes.get(index) ?? []) visible.set(name, (visible.get(name) ?? 0) + delta);
    if (token.kind === 'group') {
      out.push({ ...token, tokens: renamed(token.tokens, visible, hygiene, matchBodies.has(index)) });
    } else if (!token.fromRule) out.push(token);
    else if (isStringLiteral(token.type)) out.push(formatOrigin(token, visible, hygiene));
    else out.push(renamedLeaf(tokens, index, visible, hygiene.alias));
  }
  return out;
}

function formatOrigin(token: Extract<Token, { kind: 'leaf' }>, visible: Visible, hygiene: Hygiene): Token {
  if (!token.at) return token;
  const literal = token.at.formatText ?? token.text;
  hygiene.budget?.spend(literal.length);
  const formatText = renamedFormat(literal, visible, hygiene.alias);
  return formatText === token.text ? token : { ...token, at: { ...token.at, formatText } };
}

function scopeChanges(bindings: Binding[], budget?: ExecutionBudget): Map<number, { name: string; delta: number }[]> {
  const changes = new Map<number, { name: string; delta: number }[]>();
  for (const { names, from, to } of bindings) {
    budget?.spend(1 + names.length * 2);
    for (const [position, delta] of [
      [from, 1],
      [to, -1],
    ]) {
      const events = changes.get(position) ?? [];
      for (const name of names) events.push({ name, delta });
      changes.set(position, events);
    }
  }
  return changes;
}

/**
 * A format string with its inline arguments (`{t}`, `{t:>3}`) and its width and precision arguments (`{:w$.p$}`)
 * renamed where they name the rule's variables.
 */
function renamedFormat(text: string, visible: Visible, alias: (name: string) => string): string {
  const rename = (name: string): string => ((visible.get(name) ?? 0) > 0 ? alias(name) : name);
  return text.replaceAll(/\{\{|\{([^{}]*)\}/gu, (whole, inner: string | undefined) => {
    if (inner === undefined) return whole;
    const [argument, ...spec] = inner.split(':');
    const named = /^[\p{XID_Start}_][\p{XID_Continue}]*$/u.test(argument) ? rename(argument) : argument;
    const counts = spec
      .join(':')
      .replaceAll(/(?<![\p{XID_Continue}])([\p{XID_Start}_][\p{XID_Continue}]*)(?=\$)/gu, (name: string) =>
        rename(name)
      );
    return `{${[named, ...(spec.length > 0 ? [counts] : [])].join(':')}}`;
  });
}

function renamedLeaf(tokens: Token[], index: number, visible: Visible, alias: (name: string) => string): Token {
  const token = tokens[index] as Token & { kind: 'leaf' };
  const before = leafText(tokens[index - 1]);
  const after = leafText(tokens[index + 1]);
  const name = identifierName(token);
  const named = name !== undefined && (visible.get(name) ?? 0) > 0;
  const isVariable = named && before !== '.' && before !== '::' && after !== '!' && after !== '::';
  return isVariable ? { ...token, text: alias(token.text) } : token;
}

/** Where the `::<` of the generic arguments that the `>` at `close` ends begins (`W::<i32>`), or `close` itself. */
function turbofishStart(tokens: Token[], close: number, budget?: ExecutionBudget): number {
  let depth = 0;
  for (let index = close; index >= 0; index--) {
    budget?.spend();
    const text = leafText(tokens[index]);
    depth += text === '>' ? 1 : text === '>>' ? 2 : text === '<' ? -1 : 0;
    if (depth === 0) return leafText(tokens[index - 1]) === '::' ? index - 1 : close;
  }
  return close;
}

function followsBreakLabel(tokens: Token[], index: number): boolean {
  const previous = tokens[index];
  return previous?.kind === 'leaf' && previous.type === 'lifetime' && leafText(tokens[index - 1]) === 'break';
}

export function opensClosure(tokens: Token[], start: number, index: number, budget?: ExecutionBudget): boolean {
  return leafText(tokens[index]) === '|' && startsOperand(tokens, start, index, budget);
}

export function leafText(token: Token | undefined): string | undefined {
  return token?.kind === 'leaf' ? token.text : undefined;
}
