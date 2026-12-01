import type { ExecutionBudget } from '../interpreter/limits';
import { isStringLiteral, type Token } from './macroRules';

/**
 * Renames the variables that a rule's own `let`, `for`, `match` arms, and closure parameters introduce, where they are
 * in scope, so that they neither see nor hide the caller's variables of the same name, as rustc's hygiene keeps them
 * apart.
 */
export function hygienic(
  tokens: Token[],
  expansion: number,
  formatsInput: (macro: string) => boolean,
  budget?: ExecutionBudget
): Token[] {
  return renamed(tokens, new Map(), { suffix: `__hyg${expansion}`, formatsInput, budget });
}

/**
 * How an expansion renames: the suffix of its variables, and which macros pass their input on to a format string, so
 * that a string literal of the rule given to one has its inline arguments (`{x}`) renamed.
 */
interface Hygiene {
  budget?: ExecutionBudget;
  suffix: string;
  formatsInput: (macro: string) => boolean;
}

/** A variable's name as the rule wrote it, before `hygienic` renamed it, as `stringify!`, `assert!` and the trace show it. */
export function writtenName(name: string): string {
  return name.replace(/__hyg\d+$/, '');
}

/** A message with each variable `hygienic` renamed named as the rule wrote it. */
export function withWrittenNames(message: string): string {
  return message.replaceAll(/(?<=[\p{L}\p{N}_])__hyg\d+(?![\p{L}\p{N}_])/gu, '');
}

/** How many of the rule's own bindings of each name are in scope at a point of its code. */
type Visible = Map<string, number>;

/** The names a pattern of the rule binds, in scope from token `from` up to (not including) token `to` of a list. */
interface Binding {
  names: string[];
  from: number;
  to: number;
}

/** Where the variables of the rule's own patterns are in scope in a list of tokens, and which `{ }` groups hold arms. */
function bindingsIn(tokens: Token[], budget?: ExecutionBudget): { bindings: Binding[]; matchBodies: Set<number> } {
  const bindings: Binding[] = [];
  const matchBodies = new Set<number>();
  const closers = new Set<number>();
  for (const [index, token] of tokens.entries()) {
    if (token.kind !== 'leaf' || !token.fromRule || closers.has(index)) continue;
    if (token.text === 'let') bindings.push(...letBindings(tokens, index, budget));
    else if (token.text === 'for') bindings.push(...forBindings(tokens, index, budget));
    else if (token.text === 'match') {
      const body = conditionEnd(tokens, index, false, budget);
      if (body !== undefined) matchBodies.add(body);
    } else if (token.text === '|' && opensClosure(tokens, 0, index)) {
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
function letBindings(tokens: Token[], index: number, budget?: ExecutionBudget): Binding[] {
  const patternStop = patternEnd(tokens, index + 1, ['=', ':', 'else', ';'], budget);
  const names = patternNames(tokens.slice(index + 1, patternStop), budget);
  const pattern = { names, from: index + 1, to: patternStop };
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
function conditionEnd(tokens: Token[], start: number, atChain: boolean, budget?: ExecutionBudget): number | undefined {
  let open = 0;
  for (let at = start + 1; at < tokens.length; at++) {
    budget?.spend();
    const text = leafText(tokens[at]);
    if (isBrace(tokens[at])) {
      if (at === start + 1 || startsOperand(tokens, at - 1, budget)) continue;
      if (open === 0) return at;
      open--;
    } else if (text && SCRUTINEE_BLOCK_WORDS.has(text)) {
      open++;
    } else if (atChain && text === '&&' && open === 0) {
      return at;
    }
  }
  return undefined;
}

/** Whether a `{ }` after this token is an operand: after `else` or an operator, not after an expression's end. */
function startsOperand(tokens: Token[], index: number, budget?: ExecutionBudget): boolean {
  const text = leafText(tokens[index]);
  if (text === undefined) return false;
  if ((text === '>' || text === '>>') && turbofishStart(tokens, index, budget) !== index) return false;
  return BLOCK_OPERAND_PREFIXES.has(text) || (!/^[\w'"]/.test(text) && ![')', ']', '?'].includes(text));
}

const BLOCK_OPERAND_PREFIXES = new Set(['else', 'const', 'async', 'move', 'if', 'while', 'match', 'in']);
const SCRUTINEE_BLOCK_WORDS = new Set(['if', 'match', 'while', 'for', 'loop', 'unsafe']);

/** A `for`'s names: in its pattern and its body, not in what it iterates. */
function forBindings(tokens: Token[], index: number, budget?: ExecutionBudget): Binding[] {
  // A `for` is no loop in `impl Trait for Type` or the `for<'a>` of a bound.
  if (implFor(tokens, index, budget) || leafText(tokens[index + 1]) === '<') return [];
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
function armBindings(tokens: Token[], budget?: ExecutionBudget): Binding[] {
  const bindings: Binding[] = [];
  let start = 0;
  while (start < tokens.length) {
    const arrow = patternEnd(tokens, start, ['=>'], budget);
    const names = patternNames(tokens.slice(start, patternEnd(tokens, start, ['if'], budget, arrow)), budget);
    // An arm's body is a `{ ... }` block or an expression up to the next `,`.
    const end = isBrace(tokens[arrow + 1]) ? arrow + 2 : patternEnd(tokens, arrow + 1, [','], budget);
    bindings.push({ names, from: start, to: end });
    start = leafText(tokens[end]) === ',' ? end + 1 : end;
  }
  return bindings;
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
    } else if (inType) depth += text === '<' ? 1 : text === '>' ? -1 : 0;
    else if (text === ':') inType = true;
    else pattern.push(token);
  }
}

/** The lowercase words of a pattern that bind nothing: keywords and the literals `true` and `false`. */
const PATTERN_WORDS = new Set(['_', 'mut', 'ref', 'in', 'if', 'true', 'false', 'self']);

/**
 * The variables a pattern of a rule's own code binds: its lowercase names, but not the paths, functions, and
 * constructors they are parts of (`Some(x)`, `S::A`), nor the field names of a struct pattern (`S { a: x }`).
 */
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
    const isName = /^[\p{Ll}_][\p{L}\p{N}_]*$/u.test(token.text);
    if (isName && token.fromRule && !PATTERN_WORDS.has(token.text)) binders.add(token.text);
  }
}

/** Whether a macro takes a format string. */
export function isFormatMacro(name: string): boolean {
  return FORMAT_MACROS.has(name);
}

/** The macros with a format string, by the argument it is: after `write!`'s target and `assert!`'s condition. */
const FORMAT_MACROS = new Map([
  ['format', 0],
  ['print', 0],
  ['println', 0],
  ['eprint', 0],
  ['eprintln', 0],
  ['panic', 0],
  ['format_args', 0],
  ['write', 1],
  ['writeln', 1],
  ['assert', 1],
  ['assert_eq', 2],
  ['assert_ne', 2],
]);

/**
 * Renames the rule's variables (`x` to `x__hyg2`) where its code uses them in their scope: not as fields, paths, or
 * macros, not as a struct expression's field name (whose shorthand `S { x }` becomes `S { x: x__hyg2 }`), and in a
 * string literal only where it is a format string, here or in a macro it is passed to, whose inline arguments (`{x}`)
 * name variables.
 */
function renamed(tokens: Token[], outer: Visible, hygiene: Hygiene, context?: GroupContext): Token[] {
  hygiene.budget?.spend(outer.size + tokens.length);
  const visible = new Map(outer);
  const { bindings, matchBodies } = bindingsIn(tokens, hygiene.budget);
  const changes = scopeChanges(
    context === 'match' ? [...bindings, ...armBindings(tokens, hygiene.budget)] : bindings,
    hygiene.budget
  );
  const formatIndex = formatPosition(tokens, context);
  const out: Token[] = [];
  for (const [index, token] of tokens.entries()) {
    for (const { name, delta } of changes.get(index) ?? []) visible.set(name, (visible.get(name) ?? 0) + delta);
    const formatString = index === formatIndex;
    if (token.kind === 'group') {
      const inner = matchBodies.has(index) ? 'match' : groupContext(tokens, index, hygiene);
      out.push({ ...token, tokens: renamed(token.tokens, visible, hygiene, inner) });
    } else if (!token.fromRule) out.push(token);
    else if (formatString) out.push({ ...token, text: renamedFormat(token.text, visible, hygiene.suffix) });
    else if (isStringLiteral(token.type)) out.push(token);
    else out.push(...renamedLeaf(tokens, index, visible, hygiene.suffix, context === 'struct'));
  }
  return out;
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

function formatPosition(tokens: Token[], context?: GroupContext): number {
  if (typeof context === 'number') return formatStringIndex(tokens, context);
  return context === 'forwarded' ? firstString(tokens) : -1;
}

/** The first string literal of a macro's input, which another macro it is passed to may take as its format string. */
function firstString(tokens: Token[]): number {
  return tokens.findIndex((token) => token.kind === 'leaf' && isStringLiteral(token.type));
}

/**
 * Where a format macro's format string is: the first string literal of the argument at `position` (after `write!`'s
 * target and `assert!`'s condition), or -1.
 */
function formatStringIndex(tokens: Token[], position: number): number {
  const separators = argumentSeparators(tokens);
  let argument = 0;
  for (const [index, token] of tokens.entries()) {
    if (separators.has(index)) argument++;
    else if (argument === position && token.kind === 'leaf' && isStringLiteral(token.type)) return index;
  }
  return -1;
}

const ANGLE_CLOSES = new Map([
  ['>', 1],
  ['>>', 2],
]);

/**
 * The commas that separate a macro's arguments: those outside a turbofish (`f::<A, B>()`) and a closure's parameters
 * (`|a, b|`), which are not token groups.
 */
function argumentSeparators(tokens: Token[]): Set<number> {
  const separators = new Set<number>();
  let angles = 0;
  let inParams = false;
  for (const [index, token] of tokens.entries()) {
    const text = leafText(token);
    if (inParams) inParams = text !== '|';
    else if (text === '<' && (angles > 0 || leafText(tokens[index - 1]) === '::')) angles++;
    else if (angles > 0) angles = Math.max(0, angles - (ANGLE_CLOSES.get(text ?? '') ?? 0));
    else if (text === ',') separators.add(index);
    else inParams = opensClosure(tokens, 0, index);
  }
  return separators;
}

/**
 * What a group is: a struct's fields, a `match`'s arms, a format macro's arguments, by its format string's place, or
 * the input of a macro that passes it on to a format string (`say!("{x}")`).
 */
type GroupContext = 'struct' | 'match' | 'forwarded' | number;

/**
 * A format string with its inline arguments (`{t}`, `{t:>3}`) and its width and precision arguments (`{:w$.p$}`)
 * renamed where they name the rule's variables.
 */
function renamedFormat(text: string, visible: Visible, suffix: string): string {
  const rename = (name: string): string => ((visible.get(name) ?? 0) > 0 ? `${name}${suffix}` : name);
  return text.replaceAll(/\{\{|\{([^{}]*)\}/gu, (whole, inner: string | undefined) => {
    if (inner === undefined) return whole;
    const [argument, ...spec] = inner.split(':');
    const named = /^[\p{L}_][\p{L}\p{N}_]*$/u.test(argument) ? rename(argument) : argument;
    const counts = spec
      .join(':')
      .replaceAll(/(?<![\p{L}\p{N}_])([\p{L}_][\p{L}\p{N}_]*)(?=\$)/gu, (name: string) => rename(name));
    return `{${[named, ...(spec.length > 0 ? [counts] : [])].join(':')}}`;
  });
}

/** A leaf, renamed where it is one of the rule's variables; in a struct's fields, a field name stays as it is. */
function renamedLeaf(tokens: Token[], index: number, visible: Visible, suffix: string, inStruct: boolean): Token[] {
  const token = tokens[index] as Token & { kind: 'leaf' };
  const before = leafText(tokens[index - 1]);
  const after = leafText(tokens[index + 1]);
  const named = (visible.get(token.text) ?? 0) > 0;
  const isVariable = named && before !== '.' && before !== '::' && after !== '!' && after !== '::';
  if (!isVariable) return [token];
  const fieldPlace = inStruct && (index === 0 || before === ',');
  if (fieldPlace && after === ':') return [token];
  const variable = { ...token, text: `${token.text}${suffix}` };
  if (fieldPlace && (after === ',' || after === undefined)) {
    return [token, { kind: 'leaf', text: ':', type: ':', fromRule: true }, variable];
  }
  return [variable];
}

function groupContext(tokens: Token[], index: number, hygiene: Hygiene): GroupContext | undefined {
  const group = tokens[index] as Token & { kind: 'group' };
  const before = leafText(tokens[index - 1]);
  // Generic arguments may end in `>>`, which the lexer keeps one token (`Wrapper::<Vec<i32>> { v }`).
  const closesGenerics = before === '>' || before === '>>';
  const name = leafText(tokens[closesGenerics ? turbofishStart(tokens, index - 1, hygiene.budget) - 1 : index - 1]);
  if (
    group.open === '{' &&
    name !== undefined &&
    /^[\p{Lu}]/u.test(name) &&
    !endsCondition(tokens, index, hygiene.budget) &&
    !endsReturnType(tokens, index, hygiene.budget)
  ) {
    return 'struct';
  }
  if (before !== '!') return undefined;
  const macro = leafText(tokens[index - 2]) ?? '';
  return FORMAT_MACROS.get(macro) ?? (hygiene.formatsInput(macro) ? 'forwarded' : undefined);
}

/**
 * Whether a `{ }` group after an uppercase name is the body of an `if`, `while`, `match` or `for` whose header ends with
 * that name (`if s == State::Done { n }`), which Rust reads as a block, not a struct; a `let` pattern before any `=`
 * (`if let State::A { x } = s`) and a `for` pattern before `in` (`for P { x, y } in ps`) are struct patterns.
 */
function endsCondition(tokens: Token[], index: number, budget?: ExecutionBudget): boolean {
  let scrutinee = false;
  for (let at = index - 1; at >= 0; at--) {
    budget?.spend();
    const token = tokens[at];
    // A parenthesized or bracketed part belongs to the scrutinee (`if (v) == B`, `if Some(v) == B`); a block does not.
    if (token.kind === 'group' && token.open !== '{') continue;
    const text = leafText(token);
    if (text === undefined || text === ';' || text === '=>') return false;
    if (text === '=') scrutinee = true;
    if ((text === 'let' && !scrutinee) || text === 'for') return false;
    if (['if', 'while', 'match', 'in'].includes(text)) return true;
  }
  return false;
}

const ANGLE_DEPTHS = new Map([
  ['>', 1],
  ['>>', 2],
  ['<', -1],
]);

/** The tokens that end an expression before any return type could begin. */
const RETURN_TYPE_STOPS = new Set([';', '=', '=>', ',', '|', '||', 'let']);

/**
 * Whether a `{ }` group follows the return type of a function or closure (`-> W { x }`, `-> Vec<W> { v }`), which makes
 * it a body, not a struct; the type is read back to its `->` across generic arguments and `( )`/`[ ]` groups.
 */
function endsReturnType(tokens: Token[], index: number, budget?: ExecutionBudget): boolean {
  let depth = 0;
  for (let at = index - 1; at >= 0; at--) {
    budget?.spend();
    const token = tokens[at];
    if (token.kind === 'group' && token.open === '{') return false;
    const text = leafText(token) ?? '';
    depth += ANGLE_DEPTHS.get(text) ?? 0;
    if (depth > 0) continue;
    if (text === '->') return true;
    if (RETURN_TYPE_STOPS.has(text)) return false;
  }
  return false;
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

/** The keywords an operand follows, so that a `|` after one opens a closure (`break |x| x + 1`). */
const OPERAND_KEYWORDS = new Set(['move', 'async', 'return', 'break']);

/** Whether the token at `index` is a `|` that opens a closure's parameters: one where an operand begins. */
export function opensClosure(tokens: Token[], start: number, index: number): boolean {
  if (leafText(tokens[index]) !== '|') return false;
  if (index === start) return true;
  const previous = tokens[index - 1];
  if (previous.kind !== 'leaf') return false;
  // `break 'a |x| x + 1` breaks with a closure.
  if (/^'[\p{L}_][\p{L}\p{N}_]*$/u.test(previous.text)) return leafText(tokens[index - 2]) === 'break';
  return OPERAND_KEYWORDS.has(previous.text) || (/^[^\p{L}\p{N}_'"]/u.test(previous.text) && previous.text !== '?');
}

export function leafText(token: Token | undefined): string | undefined {
  return token?.kind === 'leaf' ? token.text : undefined;
}
