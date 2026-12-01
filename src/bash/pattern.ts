// code-gauge-allow-file fileNcss -- Keeps the plain and the extended matchers over one atom and bracket reader.
/**
 * Clean-room shell wildcard and POSIX bracket pattern matcher for `case`, `[[ == ]]`, and parameter-expansion
 * pattern operators (`#`, `##`, `%`, `%%`, `/`, `//`, `/#`, `/%`, `^`, `,`, `~`).
 * Backslashes quote the following pattern character; unquoted `*`, `?`, and `[...]` act as wildcards.
 */

import type { StepMeter } from './budget';
import { rejectUnsupportedBracketClass } from './capabilities';
import { charactersOf, lowerCase, POSIX_CHARACTER_CLASSES } from './characters';
import { type ExtendedNode, ExtendedPattern } from './extendedPattern';

type BracketSpec =
  | { kind: 'char'; c: string }
  | { kind: 'range'; low: number; high: number }
  | { kind: 'class'; test: ((c: string) => boolean) | undefined }
  | { kind: 'unsupportedCollating' };

type GlobAtom =
  | { kind: 'star' }
  | { kind: 'any' }
  | { kind: 'char'; c: string }
  /** A bracket expression, which with `fold` also matches a character whose other case it matches. */
  | { kind: 'bracket'; negated: boolean; specs: BracketSpec[]; fold?: boolean };

export interface CompiledGlob {
  readonly atoms: readonly GlobAtom[];
  readonly hasStar: boolean;
  /** The pattern as `extglob` groups, which the matchers below use instead of `atoms` when it has any. */
  readonly extended?: ExtendedPattern;
}

/** How a pattern is read: with `extglob` groups, and ignoring case as `nocasematch` and `nocaseglob` do. */
export interface PatternMode {
  readonly extmatch?: boolean;
  readonly fold?: boolean;
}

const CHARACTER_CLASSES: Record<string, (c: string) => boolean> = {
  ...POSIX_CHARACTER_CLASSES,
  ascii: (c) => (c.codePointAt(0) as number) < 128,
  word: (c) => /^[\p{L}\p{N}_]$/u.test(c),
};

interface BracketScanMemo {
  readonly failedAfterFirst: Uint8Array;
  readonly failedSubbracket: Uint8Array;
}

/** Whether the entire `text` matches `pattern`. */
export function matchesPattern(pattern: string, text: string, spend: StepMeter, mode: PatternMode = {}): boolean {
  const chars = charactersOf(text);
  return matchesSlice(compileGlob(pattern, spend, mode), chars, 0, chars.length, spend);
}

/** Whether `pattern` contains any unescaped `*`, `?`, or closed `[...]` wildcard. */
export function hasPatternCharacters(pattern: string, spend: StepMeter): boolean {
  return compileGlobInternal(pattern, spend, false, true).atoms.some((atom) => atom.kind !== 'char');
}

/** Whether `pattern` contains an unescaped extended-glob operator (`?(...)`, `*(...)`, `+(...)`, `@(...)`, `!(...)`) outside `[...]`. */
export function hasExtendedGlob(pattern: string, spend: StepMeter): boolean {
  const chars = charactersOf(pattern);
  return scanExtendedGlob(chars, spend, createBracketScanMemo(chars.length)).closed;
}

/** Escapes shell glob, bracket-expression, and extended-pattern operators (`|` among them) so `text` matches literally. */
export function quotePattern(text: string): string {
  return text.replaceAll(/[*?[\]\\!^\-+@():=.|]/g, (c) => `\\${c}`);
}

/** Compiles a shell pattern into a sequence of wildcard, literal, and bracket atoms, or into `extglob` groups. */
export function compileGlob(pattern: string, spend: StepMeter, mode: PatternMode = {}): CompiledGlob {
  const glob = compileGlobInternal(pattern, spend, mode.extmatch ?? false, false);
  const folded = mode.fold ? { ...glob, atoms: glob.atoms.map(foldAtom) } : glob;
  if (!mode.extmatch || !hasExtendedGlob(pattern, spend)) return folded;
  const chars = charactersOf(pattern);
  const nodes = parseExtendedNodes(
    chars,
    0,
    chars.length,
    spend,
    createBracketScanMemo(chars.length),
    mode.fold ?? false
  );
  return { ...folded, extended: new ExtendedPattern(nodes) };
}

/** An atom that also matches the other case of each character it matches. */
function foldAtom(atom: GlobAtom): GlobAtom {
  if (atom.kind === 'char')
    return { kind: 'bracket', negated: false, specs: [{ kind: 'char', c: atom.c }], fold: true };
  return atom.kind === 'bracket' ? { ...atom, fold: true } : atom;
}

/** Reads `chars[start..end]` as a sequence of characters, `*`, and `extglob` groups split at their `|`. */
// code-gauge-allow functionCognitiveComplexity -- Reads characters, `*`, and nested groups split at `|` in one pass over the pattern.
function parseExtendedNodes(
  chars: readonly string[],
  start: number,
  end: number,
  spend: StepMeter,
  memo: BracketScanMemo,
  fold: boolean
): ExtendedNode[] {
  const nodes: ExtendedNode[] = [];
  for (let i = start; i < end;) {
    spend();
    const c = chars[i];
    const group =
      '?*+@!'.includes(c) && chars[i + 1] === '(' ? findGroupEnd(chars, i + 2, end, spend, memo) : undefined;
    if (group) {
      const bounds = [i + 1, ...group.separators, group.close];
      const alternatives = bounds
        .slice(1)
        .map((bound, index) => parseExtendedNodes(chars, bounds[index] + 1, bound, spend, memo, fold));
      nodes.push({ kind: 'group', operator: c as '?' | '*' | '+' | '@' | '!', alternatives });
      i = group.close + 1;
      continue;
    }
    if (c === '*') {
      if (nodes.at(-1)?.kind !== 'star') nodes.push({ kind: 'star' });
      i++;
      continue;
    }
    const { atom, next } = readGlobAtom(chars, i, spend, memo);
    if (atom.kind === 'bracket' && atom.specs.some((spec) => spec.kind === 'unsupportedCollating')) {
      rejectUnsupportedBracketClass();
    }
    const matcherAtom = fold ? foldAtom(atom) : atom;
    nodes.push({ kind: 'character', matcher: { matches: (ch) => matchesAtom(matcherAtom, ch) } });
    i = next;
  }
  return nodes;
}

/** The `)` that closes a group whose text starts at `start`, and the `|` that separate its alternatives. */
function findGroupEnd(
  chars: readonly string[],
  start: number,
  end: number,
  spend: StepMeter,
  memo: BracketScanMemo
): { close: number; separators: number[] } | undefined {
  const separators: number[] = [];
  let depth = 0;
  for (let i = start; i < end;) {
    spend();
    const skipped = skipQuotedPiece(chars, i, spend, memo);
    if (skipped !== undefined) {
      i = skipped;
      continue;
    }
    const c = chars[i];
    if (c === '(') depth++;
    else if (c === ')') {
      if (depth === 0) return { close: i, separators };
      depth--;
    } else if (c === '|' && depth === 0) separators.push(i);
    i++;
  }
  return undefined;
}

function compileGlobInternal(
  pattern: string,
  spend: StepMeter,
  extmatch: boolean,
  allowUnsupportedSpecs: boolean
): CompiledGlob {
  const chars = charactersOf(pattern);
  const memo = createBracketScanMemo(chars.length);
  const literalFrom = extmatch ? scanExtendedGlob(chars, spend, memo).firstUnclosedOpener : undefined;
  const atoms: GlobAtom[] = [];
  let hasStar = false;
  for (let i = 0; i < chars.length;) {
    spend();
    if (literalFrom !== undefined && i >= literalFrom) {
      atoms.push({ kind: 'char', c: chars[i] });
      i++;
      continue;
    }
    const { atom, next } = readGlobAtom(chars, i, spend, memo);
    if (
      !allowUnsupportedSpecs &&
      atom.kind === 'bracket' &&
      atom.specs.some((s) => s.kind === 'unsupportedCollating')
    ) {
      rejectUnsupportedBracketClass();
    }
    if (atom.kind === 'star') {
      hasStar = true;
      if (atoms.at(-1)?.kind !== 'star') atoms.push(atom);
    } else {
      atoms.push(atom);
    }
    i = next;
  }
  return { atoms, hasStar };
}

function createBracketScanMemo(length: number): BracketScanMemo {
  return {
    failedAfterFirst: new Uint8Array(length + 1),
    failedSubbracket: new Uint8Array(length + 1),
  };
}

function scanExtendedGlob(
  chars: readonly string[],
  spend: StepMeter,
  memo: BracketScanMemo
): { closed: boolean; firstUnclosedOpener: number | undefined } {
  const stack: (number | undefined)[] = [];
  for (let i = 0; i < chars.length;) {
    spend();
    const skipped = skipQuotedPiece(chars, i, spend, memo);
    if (skipped !== undefined) {
      i = skipped;
      continue;
    }
    const c = chars[i];
    if ('?*+@!'.includes(c) && chars[i + 1] === '(') {
      stack.push(i);
      i += 2;
      continue;
    } else if (c === '(') {
      stack.push(undefined);
    } else if (c === ')' && stack.length > 0 && stack.pop() !== undefined) {
      return { closed: true, firstUnclosedOpener: undefined };
    }
    i++;
  }
  return { closed: false, firstUnclosedOpener: stack.find((opener) => opener !== undefined) };
}

/** The index after an escaped character or a bracket expression at `i`, which hide `(`, `|`, and `)`. */
function skipQuotedPiece(
  chars: readonly string[],
  i: number,
  spend: StepMeter,
  memo: BracketScanMemo
): number | undefined {
  if (chars[i] === '\\') return i + 2;
  if (chars[i] !== '[') return undefined;
  return readBracketExpression(chars, i + 1, spend, memo)?.next;
}

function readGlobAtom(
  chars: readonly string[],
  i: number,
  spend: StepMeter,
  memo: BracketScanMemo
): { atom: GlobAtom; next: number } {
  const c = chars[i];
  if (c === '*') return { atom: { kind: 'star' }, next: i + 1 };
  if (c === '?') return { atom: { kind: 'any' }, next: i + 1 };
  if (c === '\\') return { atom: { kind: 'char', c: i + 1 < chars.length ? chars[i + 1] : '\\' }, next: i + 2 };
  if (c === '[') {
    const bracket = readBracketExpression(chars, i + 1, spend, memo);
    if (bracket) {
      return { atom: { kind: 'bracket', negated: bracket.negated, specs: bracket.specs }, next: bracket.next };
    }
  }
  return { atom: { kind: 'char', c }, next: i + 1 };
}

/** End index of the shortest prefix of `chars[start..]` matching `glob`, or `undefined` if none matches. */
export function shortestPrefixMatch(
  glob: CompiledGlob,
  chars: readonly string[],
  start: number,
  spend: () => void
): number | undefined {
  if (glob.extended) return extremeOf(glob.extended.endsFrom(chars, start, chars.length, spend), Math.min);
  if (!glob.hasStar) {
    const end = start + glob.atoms.length;
    return end <= chars.length && matchesFixed(glob.atoms, chars, start, spend) ? end : undefined;
  }
  return scanStates(glob.atoms, chars, start, chars.length, true, spend);
}

function extremeOf(positions: ReadonlySet<number>, pick: (a: number, b: number) => number): number | undefined {
  let extreme: number | undefined;
  // Folding keeps a long value's many positions out of one call's arguments, which engines limit.
  for (const position of positions) extreme = extreme === undefined ? position : pick(extreme, position);
  return extreme;
}

/** The start of a suffix of `chars` that an extended pattern matches, the last or the first such start. */
function extendedSuffixStart(
  glob: CompiledGlob,
  chars: readonly string[],
  shortest: boolean,
  spend: () => void
): number | undefined {
  const { nodes } = glob.extended as ExtendedPattern;
  // A leading `*` may match nothing, so the shortest suffix that `*R` matches is the shortest one `R` matches, and the
  // longest is the whole text once any suffix matches `R`; this keeps the `*` from rescanning the text at every start.
  const stars = nodes.findIndex((node) => node.kind !== 'star');
  const leading = stars === -1 ? nodes.length : stars;
  const rest = leading > 0 ? new ExtendedPattern(nodes.slice(leading)) : (glob.extended as ExtendedPattern);
  const scansShortest = shortest || leading > 0;
  for (let offset = 0; offset <= chars.length; offset++) {
    const start = scansShortest ? chars.length - offset : offset;
    if (rest.endsFrom(chars, start, chars.length, spend).has(chars.length))
      return shortest || leading === 0 ? start : 0;
  }
  return undefined;
}

/** End index of the longest prefix of `chars[start..]` matching `glob`, or `undefined` if none matches. */
export function longestPrefixMatch(
  glob: CompiledGlob,
  chars: readonly string[],
  start: number,
  spend: () => void
): number | undefined {
  if (glob.extended) return extremeOf(glob.extended.endsFrom(chars, start, chars.length, spend), Math.max);
  if (!glob.hasStar) {
    const end = start + glob.atoms.length;
    return end <= chars.length && matchesFixed(glob.atoms, chars, start, spend) ? end : undefined;
  }
  return scanStates(glob.atoms, chars, start, chars.length, false, spend);
}

/** Start index of the shortest suffix of `chars` matching `glob`, or `undefined` if none matches. */
export function shortestSuffixMatch(
  glob: CompiledGlob,
  chars: readonly string[],
  spend: () => void
): number | undefined {
  if (glob.extended) return extendedSuffixStart(glob, chars, true, spend);
  const reversedEnd = shortestPrefixMatch(reverseGlob(glob), chars.toReversed(), 0, spend);
  return reversedEnd === undefined ? undefined : chars.length - reversedEnd;
}

/** Start index of the longest suffix of `chars` matching `glob`, or `undefined` if none matches. */
export function longestSuffixMatch(
  glob: CompiledGlob,
  chars: readonly string[],
  spend: () => void
): number | undefined {
  if (glob.extended) return extendedSuffixStart(glob, chars, false, spend);
  const reversedEnd = longestPrefixMatch(reverseGlob(glob), chars.toReversed(), 0, spend);
  return reversedEnd === undefined ? undefined : chars.length - reversedEnd;
}

/**
 * Finds the leftmost-longest substring `chars[start..end]` with `start >= from` matching `glob` in one pass,
 * or `undefined` when no match exists in `chars[from..]`.
 */
// code-gauge-allow functionCognitiveComplexity -- Runs the extended matcher or the single-pass atom automaton for the leftmost-longest match.
export function nextLeftmostLongestMatch(
  glob: CompiledGlob,
  chars: readonly string[],
  from: number,
  spend: () => void
): { start: number; end: number } | undefined {
  if (glob.extended) {
    // A leading `*` already reaches every later start, so a pattern led by one that fails here fails everywhere.
    const leadingStar = startsWithStar(glob.extended.nodes);
    for (let start = from; start <= chars.length; start++) {
      const end = extremeOf(glob.extended.endsFrom(chars, start, chars.length, spend), Math.max);
      if (end !== undefined && (end > start || start < chars.length || chars.length === 0)) return { start, end };
      if (leadingStar) return undefined;
    }
    return undefined;
  }
  const count = glob.atoms.length;
  if (from >= chars.length) {
    return chars.length === 0 && from === 0 && glob.atoms.every((atom) => atom.kind === 'star')
      ? { start: 0, end: 0 }
      : undefined;
  }
  let starts = new Int32Array(count + 1).fill(-1);
  let next = new Int32Array(count + 1).fill(-1);
  let best: { start: number; end: number } | undefined;
  for (let pos = from; pos < chars.length; pos++) {
    spend();
    if (!best && starts[0] === -1) {
      starts[0] = pos;
      closeStarStarts(glob.atoms, starts);
      best = pickBetterMatch(best, starts[count], pos);
    }
    stepAtomStarts(glob.atoms, starts, next, chars[pos]);
    [starts, next] = [next, starts];
    next.fill(-1);
    best = pickBetterMatch(best, starts[count], pos + 1);
    if (best && !hasActiveStartAtOrBefore(starts, count, best.start)) break;
  }
  return best;
}

/**
 * Whether every match of `nodes` starts with a `*`: the first is one, or an `@(...)` or `+(...)` group each of whose
 * alternatives starts with one.
 */
function startsWithStar(nodes: readonly ExtendedNode[]): boolean {
  const [first] = nodes;
  if (first === undefined || first.kind === 'character') return false;
  if (first.kind === 'star') return true;
  return (first.operator === '@' || first.operator === '+') && first.alternatives.every(startsWithStar);
}

function reverseGlob(glob: CompiledGlob): CompiledGlob {
  return { atoms: glob.atoms.toReversed(), hasStar: glob.hasStar };
}

/** Whether `chars[start..end]` as a whole matches `glob`. */
export function matchesSlice(
  glob: CompiledGlob,
  chars: readonly string[],
  start: number,
  end: number,
  spend: () => void
): boolean {
  if (glob.extended) return glob.extended.endsFrom(chars, start, end, spend).has(end);
  if (!glob.hasStar) {
    return end - start === glob.atoms.length && matchesFixed(glob.atoms, chars, start, spend);
  }
  return scanSlice(glob.atoms, chars, start, end, spend);
}

function matchesFixed(atoms: readonly GlobAtom[], chars: readonly string[], start: number, spend: () => void): boolean {
  spend();
  for (const [offset, atom] of atoms.entries()) {
    if (!matchesAtom(atom, chars[start + offset])) return false;
  }
  return true;
}

function scanStates(
  atoms: readonly GlobAtom[],
  chars: readonly string[],
  start: number,
  limit: number,
  stopAtFirst: boolean,
  spend: () => void
): number | undefined {
  const count = atoms.length;
  let current = new Uint8Array(count + 1);
  let next = new Uint8Array(count + 1);
  current[0] = 1;
  closeStars(atoms, current);
  let matchedEnd: number | undefined = current[count] ? start : undefined;
  if (stopAtFirst && matchedEnd !== undefined) return matchedEnd;
  for (let pos = start; pos < limit; pos++) {
    spend();
    if (!stepAtoms(atoms, current, next, chars[pos])) break;
    [current, next] = [next, current];
    next.fill(0);
    if (current[count]) {
      if (stopAtFirst) return pos + 1;
      matchedEnd = pos + 1;
    }
  }
  return matchedEnd;
}

function scanSlice(
  atoms: readonly GlobAtom[],
  chars: readonly string[],
  start: number,
  end: number,
  spend: () => void
): boolean {
  const count = atoms.length;
  let current = new Uint8Array(count + 1);
  let next = new Uint8Array(count + 1);
  current[0] = 1;
  closeStars(atoms, current);
  for (let pos = start; pos < end; pos++) {
    spend();
    if (!stepAtoms(atoms, current, next, chars[pos])) return false;
    [current, next] = [next, current];
    next.fill(0);
  }
  return current[count] === 1;
}

function closeStars(atoms: readonly GlobAtom[], state: Uint8Array): void {
  for (let i = 0; i < atoms.length; i++) {
    if (state[i] && atoms[i].kind === 'star') state[i + 1] = 1;
  }
}

function stepAtoms(atoms: readonly GlobAtom[], current: Uint8Array, next: Uint8Array, ch: string): boolean {
  let anyActive = false;
  for (let i = 0; i < atoms.length; i++) {
    if (!current[i]) continue;
    const atom = atoms[i];
    if (atom.kind === 'star') {
      next[i] = 1;
      anyActive = true;
    } else if (matchesAtom(atom, ch)) {
      next[i + 1] = 1;
      anyActive = true;
    }
  }
  if (anyActive) closeStars(atoms, next);
  return anyActive;
}

function pickBetterMatch(
  best: { start: number; end: number } | undefined,
  candidateStart: number,
  candidateEnd: number
): { start: number; end: number } | undefined {
  if (candidateStart === -1) return best;
  if (!best || candidateStart < best.start || (candidateStart === best.start && candidateEnd > best.end)) {
    return { start: candidateStart, end: candidateEnd };
  }
  return best;
}

function closeStarStarts(atoms: readonly GlobAtom[], state: Int32Array): void {
  for (let i = 0; i < atoms.length; i++) {
    if (state[i] !== -1 && atoms[i].kind === 'star') state[i + 1] = minStart(state[i + 1], state[i]);
  }
}

function stepAtomStarts(atoms: readonly GlobAtom[], current: Int32Array, next: Int32Array, ch: string): void {
  for (let i = 0; i < atoms.length; i++) {
    const origin = current[i];
    if (origin === -1) continue;
    const atom = atoms[i];
    if (atom.kind === 'star') next[i] = minStart(next[i], origin);
    else if (matchesAtom(atom, ch)) next[i + 1] = minStart(next[i + 1], origin);
  }
  closeStarStarts(atoms, next);
}

function minStart(existing: number, candidate: number): number {
  return existing === -1 || candidate < existing ? candidate : existing;
}

function hasActiveStartAtOrBefore(state: Int32Array, count: number, limitStart: number): boolean {
  for (let i = 0; i < count; i++) {
    if (state[i] !== -1 && state[i] <= limitStart) return true;
  }
  return false;
}

function matchesAtom(atom: GlobAtom, ch: string): boolean {
  if (atom.kind === 'any' || atom.kind === 'star') return true;
  if (atom.kind === 'char') return ch === atom.c;
  // Bash folds case for the characters and ranges of a bracket expression, comparing the character and the range's
  // ends by their lowercase as its `towlower` does, but a class such as `[:upper:]` tests the character itself.
  const hit = atom.specs.some((spec) => {
    if (!atom.fold || (spec.kind !== 'char' && spec.kind !== 'range')) return matchesSpec(spec, ch);
    const lower = lowerCase(ch);
    if (spec.kind === 'char') return lower === lowerCase(spec.c);
    const code = lower.codePointAt(0) as number;
    const low = lowerCase(String.fromCodePoint(spec.low)).codePointAt(0) as number;
    const high = lowerCase(String.fromCodePoint(spec.high)).codePointAt(0) as number;
    return code >= low && code <= high;
  });
  return hit !== atom.negated;
}

function matchesSpec(spec: BracketSpec, ch: string): boolean {
  if (spec.kind === 'char') return ch === spec.c;
  if (spec.kind === 'range') {
    const code = ch.codePointAt(0) as number;
    return code >= spec.low && code <= spec.high;
  }
  if (spec.kind === 'unsupportedCollating') return false;
  return spec.test?.(ch) ?? false;
}

interface BracketAtom {
  c: string;
  collating: boolean;
  next: number;
}

/** Parses `[...]` starting just after `[`, or returns `undefined` if unclosed. */
function readBracketExpression(
  chars: readonly string[],
  start: number,
  spend: StepMeter,
  memo: BracketScanMemo
): { negated: boolean; specs: BracketSpec[]; next: number } | undefined {
  let pos = start;
  const negated = chars[pos] === '!' || chars[pos] === '^';
  if (negated) pos++;
  const specs: BracketSpec[] = [];
  const visited: number[] = [];
  let first = true;
  while (pos < chars.length) {
    spend();
    if (!first) {
      if (memo.failedAfterFirst[pos]) return markBracketFailure(memo, visited);
      visited.push(pos);
      if (chars[pos] === ']') return { negated, specs, next: pos + 1 };
    }
    first = false;
    const step = readBracketSpecStep(chars, pos, spend, memo);
    if (!step) return markBracketFailure(memo, visited);
    if (step.spec) specs.push(step.spec);
    pos = step.next;
  }
  return markBracketFailure(memo, visited);
}

function readBracketSpecStep(
  chars: readonly string[],
  pos: number,
  spend: StepMeter,
  memo: BracketScanMemo
): { spec?: BracketSpec; next: number } | undefined {
  const subbracket = tryReadSubbracketSpec(chars, pos, spend, memo);
  if (subbracket) return subbracket;
  const startAtom = readBracketAtom(chars, pos, spend, memo);
  if (!startAtom) return undefined;
  const afterStart = startAtom.next;
  if (chars[afterStart] === '-' && afterStart + 1 < chars.length && chars[afterStart + 1] !== ']') {
    const endAtom = readBracketAtom(chars, afterStart + 1, spend, memo);
    if (!endAtom) return undefined;
    return { spec: buildRangeSpec(startAtom, endAtom), next: endAtom.next };
  }
  const spec: BracketSpec = startAtom.collating ? { kind: 'unsupportedCollating' } : { kind: 'char', c: startAtom.c };
  return { spec, next: afterStart };
}

function markBracketFailure(memo: BracketScanMemo, visited: readonly number[]): undefined {
  for (const pos of visited) memo.failedAfterFirst[pos] = 1;
  return undefined;
}

function buildRangeSpec(startAtom: BracketAtom, endAtom: BracketAtom): BracketSpec | undefined {
  if (startAtom.collating || endAtom.collating) return { kind: 'unsupportedCollating' };
  const low = startAtom.c.codePointAt(0) as number;
  const high = endAtom.c.codePointAt(0) as number;
  return low <= high ? { kind: 'range', low, high } : undefined;
}

function tryReadSubbracketSpec(
  chars: readonly string[],
  pos: number,
  spend: StepMeter,
  memo: BracketScanMemo
): { spec: BracketSpec; next: number } | undefined {
  const kind = chars[pos + 1];
  if (chars[pos] !== '[' || (kind !== ':' && kind !== '=')) return undefined;
  const end = findSubbracketClose(chars, pos + 2, kind, spend, memo);
  if (end === undefined) return undefined;
  if (kind === '=') return { spec: { kind: 'unsupportedCollating' }, next: end + 2 };
  const name = chars
    .slice(pos + 2, end)
    .join('')
    .replaceAll(/\\(.)/g, '$1');
  const test = Object.hasOwn(CHARACTER_CLASSES, name) ? CHARACTER_CLASSES[name] : undefined;
  return { spec: { kind: 'class', test }, next: end + 2 };
}

function readBracketAtom(
  chars: readonly string[],
  pos: number,
  spend: StepMeter,
  memo: BracketScanMemo
): BracketAtom | undefined {
  if (pos >= chars.length) return undefined;
  if (chars[pos] === '[' && chars[pos + 1] === '.') {
    const end = findSubbracketClose(chars, pos + 2, '.', spend, memo);
    if (end !== undefined) return { c: '', collating: true, next: end + 2 };
  }
  if (chars[pos] === '\\') {
    return pos + 1 < chars.length ? { c: chars[pos + 1], collating: false, next: pos + 2 } : undefined;
  }
  return { c: chars[pos], collating: false, next: pos + 1 };
}

function findSubbracketClose(
  chars: readonly string[],
  from: number,
  delimiter: ':' | '=' | '.',
  spend: StepMeter,
  memo: BracketScanMemo
): number | undefined {
  const bit = delimiter === ':' ? 1 : delimiter === '=' ? 2 : 4;
  if (memo.failedSubbracket[from] & bit) return undefined;
  for (let i = from; i + 1 < chars.length; i++) {
    spend();
    if (i > from && delimiter !== '.' && chars[i] === ']') {
      return markSubbracketFailure(memo.failedSubbracket, from, i, bit);
    }
    if (chars[i] === delimiter && chars[i + 1] === ']') return i;
  }
  return markSubbracketFailure(memo.failedSubbracket, from, chars.length, bit);
}

function markSubbracketFailure(failed: Uint8Array, from: number, to: number, bit: number): undefined {
  for (let k = from; k <= to; k++) failed[k] |= bit;
  return undefined;
}
