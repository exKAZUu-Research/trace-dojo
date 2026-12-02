// code-gauge-allow-file fileNcss -- The matcher and its instruction compiler share the pattern representation and budget.
import { type AST, RegExpParser } from '@eslint-community/regexpp';

import { JVM_I_CASE_VARIANTS } from './jvmRegexCase';

/**
 * Matches translated ECMAScript patterns with a budget shared by all backtracking steps. A host RegExp runs
 * synchronously and cannot be interrupted when the budget expires.
 *
 * The pattern compiles to instructions whose choice points live on an explicit stack, so long inputs need no host
 * recursion; registers (captures and loop counters) change through an undo trail that backtracking unwinds. Each
 * single-character atom is tested by a host RegExp of that atom alone, which cannot backtrack and keeps the host's
 * character classes, Unicode properties, and case folding.
 */
export interface RegExpFlags {
  multiLine: boolean;
  ignoreCase: boolean;
  unicode: boolean;
  unicodeSets?: boolean;
  javaPattern?: boolean;
  asciiBackreferences?: ReadonlySet<number>;
  lookbehindCodePoints?: ReadonlyMap<number, boolean>;
  /** Whether failed search attempts advance by code point independent of how atoms read the input. */
  searchCodePoints?: boolean;
  dotAll: boolean;
  /**
   * Whether the matcher reads the input by UTF-16 code units, as .NET does, while the pattern reads as in Unicode
   * mode: a class tests one code unit, which is a lone surrogate when it is half of a pair.
   */
  codeUnits?: boolean;
}

export interface CompiledRegExp {
  readonly groupCount: number;
  /** The group numbers of each name, in the order the names first appear. */
  readonly names: ReadonlyMap<string, readonly number[]>;
  readonly unicode: boolean;
  readonly searchCodePoints: boolean;
  readonly javaPattern: boolean;
  readonly program: readonly Instruction[];
  readonly registerCount: number;
}

export interface RegExpMatchResult {
  /** Where each group starts and ends, from group 0, or undefined for a group that took no part in the match. */
  spans: ([number, number] | undefined)[];
}

/** Parses a pattern the host has already accepted. */
export function compileRegExp(source: string, flags: RegExpFlags): CompiledRegExp {
  const pattern = new RegExpParser({ ecmaVersion: 2025 }).parsePattern(source, 0, source.length, {
    unicode: flags.unicode && !flags.unicodeSets,
    unicodeSets: flags.unicodeSets,
  });
  const groups: AST.CapturingGroup[] = [];
  collectGroups(pattern, groups);
  const compiler = new Compiler(groups, flags);
  compiler.alternatives(pattern.alternatives, { ...flags, backward: false });
  compiler.emit({ op: 'succeed' });
  const names = new Map<string, number[]>();
  for (const [position, group] of groups.entries()) {
    if (group.name === null) continue;
    const numbers = names.get(group.name) ?? [];
    numbers.push(position + 1);
    names.set(group.name, numbers);
  }
  return {
    groupCount: groups.length,
    names,
    unicode: flags.unicode && !flags.codeUnits,
    searchCodePoints: flags.searchCodePoints ?? (flags.unicode && !flags.codeUnits),
    javaPattern: flags.javaPattern === true,
    program: compiler.program,
    registerCount: compiler.captureRegisterCount + 2 * compiler.loops,
  };
}

/** The first match at `start` (`sticky`) or after it, calling `charge` once per step. */
export function execRegExp(
  compiled: CompiledRegExp,
  input: string,
  start: number,
  sticky: boolean,
  charge: () => void
): RegExpMatchResult | undefined {
  const machine = new Machine(compiled, input, charge);
  for (let position = start; position <= input.length;) {
    const end = machine.attempt(position);
    if (end >= 0) return { spans: [[position, end], ...machine.groupSpans()] };
    if (sticky) return undefined;
    position += compiled.searchCodePoints && isSurrogatePairAt(input, position) ? 2 : 1;
  }
  return undefined;
}

/** Tests one character at a position, giving the position past it (before it, backward) or -1. */
type CharTest = (input: string, position: number) => number;

type Instruction =
  | { op: 'char'; test: CharTest }
  | { op: 'split'; first: number; second: number }
  | { op: 'jump'; to: number }
  | { op: 'save'; register: number }
  | { op: 'saveCapture'; pendingStart: number; start: number; end: number }
  | { op: 'assert'; test: (input: string, position: number) => boolean }
  | { op: 'backref'; groups: readonly number[]; backward: boolean; equal: (a: number, b: number) => boolean }
  /** A lookaround whose body follows it and ends with `succeed`; matching continues at `next`. */
  | { op: 'look'; negative: boolean; next: number; forward?: LookbehindSearch }
  | { op: 'loopInit'; count: number }
  | { op: 'loop'; count: number; min: number; max: number; greedy: boolean; enter: number; exit: number }
  | { op: 'loopEnter'; start: number; firstRegister: number; endRegister: number }
  | { op: 'loopEnd'; count: number; start: number; min: number; decide: number; emptyExit: number }
  | { op: 'succeed' };

interface Context extends RegExpFlags {
  backward: boolean;
}

interface MatchWidth {
  min: number;
  max: number;
}

interface LookbehindSearch extends MatchWidth {
  byCodePoint: boolean;
}

class Compiler {
  readonly program: Instruction[] = [];
  readonly captureRegisterCount: number;
  loops = 0;
  private readonly testCache = new Map<string, CharTest>();
  private readonly unicode: boolean;
  private readonly codeUnits: boolean;

  constructor(
    private readonly groups: readonly AST.CapturingGroup[],
    flags: RegExpFlags
  ) {
    this.unicode = flags.unicode;
    this.codeUnits = flags.codeUnits === true;
    this.captureRegisterCount = 2 * (groups.length + 1) + (flags.javaPattern ? groups.length : 0);
  }

  emit(instruction: Instruction): number {
    this.program.push(instruction);
    return this.program.length - 1;
  }

  alternatives(alternatives: readonly AST.Alternative[], context: Context): void {
    const jumps: Extract<Instruction, { op: 'jump' }>[] = [];
    for (const [position, alternative] of alternatives.entries()) {
      if (position === alternatives.length - 1) {
        this.sequence(alternative.elements, context);
        break;
      }
      const split: Extract<Instruction, { op: 'split' }> = { op: 'split', first: this.program.length + 1, second: 0 };
      this.emit(split);
      this.sequence(alternative.elements, context);
      const jump: Extract<Instruction, { op: 'jump' }> = { op: 'jump', to: 0 };
      this.emit(jump);
      jumps.push(jump);
      split.second = this.program.length;
    }
    for (const jump of jumps) jump.to = this.program.length;
  }

  private sequence(elements: readonly AST.Element[], context: Context): void {
    const ordered = context.backward ? elements.toReversed() : elements;
    for (const element of ordered) this.element(element, context);
  }

  private element(element: AST.Element, context: Context): void {
    switch (element.type) {
      case 'Character':
      case 'CharacterClass':
      case 'CharacterSet':
      case 'ExpressionCharacterClass': {
        if (this.codeUnits && element.type === 'Character' && element.value > 0xff_ff)
          this.codeUnitsOf(element, context);
        else this.emit({ op: 'char', test: this.charTest(element, context) });
        return;
      }
      case 'Group': {
        this.alternatives(element.alternatives, element.modifiers ? modified(context, element.modifiers) : context);
        return;
      }
      case 'CapturingGroup': {
        this.capture(element, context);
        return;
      }
      case 'Quantifier': {
        this.quantifier(element, context);
        return;
      }
      case 'Assertion': {
        this.assertion(element, context);
        return;
      }
      case 'Backreference': {
        this.backreference(element, context);
        return;
      }
    }
  }

  private capture(element: AST.CapturingGroup, context: Context): void {
    const group = this.groups.indexOf(element) + 1;
    const start = 2 * group + (context.backward ? 1 : 0);
    const end = 2 * group + (context.backward ? 0 : 1);
    const pendingStart = context.javaPattern ? 2 * (this.groups.length + 1) + group - 1 : start;
    this.emit({ op: 'save', register: pendingStart });
    this.alternatives(element.alternatives, context);
    this.emit(context.javaPattern ? { op: 'saveCapture', pendingStart, start, end } : { op: 'save', register: end });
  }

  private backreference(element: AST.Backreference, context: Context): void {
    const groups = element.ambiguous ? element.resolved : [element.resolved];
    const equal = context.asciiBackreferences?.has(element.start)
      ? asciiCaseInsensitiveEqual
      : context.ignoreCase
        ? caseInsensitiveEqual(context.unicode, context.javaPattern === true)
        : (a: number, b: number): boolean => a === b;
    this.emit({
      op: 'backref',
      groups: groups.map((group) => this.groups.indexOf(group) + 1),
      backward: context.backward,
      equal,
    });
  }

  /** A character beyond the BMP, read by code units: its two, which match one by one and have no case. */
  private codeUnitsOf(element: AST.Character, context: Context): void {
    const units = String.fromCodePoint(element.value).split('');
    for (const unit of context.backward ? units.toReversed() : units)
      this.emit({ op: 'char', test: literalTest(codeUnitAt(unit, 0), false, context.backward) });
  }

  /** A counted loop with a choice to exit once it has met the minimum. */
  private quantifier(element: AST.Quantifier, context: Context): void {
    if (element.max === 0) return;
    // Reading code units, a quantifier after a character beyond the BMP repeats its last code unit, as in .NET.
    const astral = this.codeUnits && element.element.type === 'Character' && element.element.value > 0xff_ff;
    const [high, low] = astral ? String.fromCodePoint((element.element as AST.Character).value).split('') : [];
    if (astral && !context.backward) this.emit({ op: 'char', test: literalTest(codeUnitAt(high, 0), false, false) });
    const loop = this.loops++;
    const count = this.captureRegisterCount + 2 * loop;
    const inner: AST.CapturingGroup[] = [];
    if (!context.javaPattern) collectGroups(element.element, inner);
    const numbers = inner.map((group) => this.groups.indexOf(group) + 1);
    this.emit({ op: 'loopInit', count });
    const decide: Extract<Instruction, { op: 'loop' }> = {
      op: 'loop',
      count,
      min: element.min,
      max: element.max,
      greedy: element.greedy,
      enter: 0,
      exit: 0,
    };
    const decideAt = this.emit(decide);
    decide.enter = this.emit({
      op: 'loopEnter',
      start: count + 1,
      firstRegister: numbers.length === 0 ? 0 : 2 * Math.min(...numbers),
      endRegister: numbers.length === 0 ? 0 : 2 * Math.max(...numbers) + 2,
    });
    if (astral) this.emit({ op: 'char', test: literalTest(codeUnitAt(low, 0), false, context.backward) });
    else this.element(element.element, context);
    this.emit({
      op: 'loopEnd',
      count,
      start: count + 1,
      min: element.min,
      decide: decideAt,
      emptyExit: context.javaPattern ? this.program.length + 1 : -1,
    });
    decide.exit = this.program.length;
    if (astral && context.backward) this.emit({ op: 'char', test: literalTest(codeUnitAt(high, 0), false, true) });
  }

  private assertion(element: AST.Assertion, context: Context): void {
    switch (element.kind) {
      case 'start': {
        const { multiLine } = context;
        this.emit({
          op: 'assert',
          test: (input, position) => position === 0 || (multiLine && isLineTerminator(codeUnitAt(input, position - 1))),
        });
        return;
      }
      case 'end': {
        const { multiLine } = context;
        this.emit({
          op: 'assert',
          test: (input, position) =>
            position === input.length || (multiLine && isLineTerminator(codeUnitAt(input, position))),
        });
        return;
      }
      case 'word': {
        const word = hostTest(String.raw`\w`, context, false, this.codeUnits);
        const { negate } = element;
        this.emit({
          op: 'assert',
          test: (input, position) => {
            const before = position > 0 && word(input, position - 1) >= 0;
            const after = position < input.length && word(input, position) >= 0;
            return (before !== after) !== negate;
          },
        });
        return;
      }
      case 'lookahead':
      case 'lookbehind': {
        const behind = element.kind === 'lookbehind';
        const byCodePoint = behind ? context.lookbehindCodePoints?.get(element.start) : undefined;
        const look: Extract<Instruction, { op: 'look' }> = { op: 'look', negative: element.negate, next: 0 };
        if (byCodePoint !== undefined) look.forward = { ...alternativesWidth(element.alternatives), byCodePoint };
        this.emit(look);
        this.alternatives(element.alternatives, { ...context, backward: behind && !look.forward });
        this.emit({ op: 'succeed' });
        look.next = this.program.length;
        return;
      }
    }
  }

  private charTest(
    element: AST.Character | AST.CharacterClass | AST.CharacterSet | AST.ExpressionCharacterClass,
    context: Context
  ): CharTest {
    if (element.type === 'Character' && !context.ignoreCase && !isTrailingSurrogateLiteral(element.value, context)) {
      return literalTest(element.value, this.unicode && !this.codeUnits, context.backward);
    }
    // A character stands alone by its code point, since its escape may read differently out of its context.
    const source =
      element.type === 'Character'
        ? this.unicode
          ? String.raw`\u{${element.value.toString(16)}}`
          : String.raw`\u${element.value.toString(16).padStart(4, '0')}`
        : element.raw;
    const key = `${flagsOf(context)}${context.backward ? '<' : '>'}${source}`;
    let test = this.testCache.get(key);
    if (!test) {
      test = atomTest(source, context, this.codeUnits);
      this.testCache.set(key, test);
    }
    return test;
  }
}

function alternativesWidth(alternatives: readonly AST.Alternative[]): MatchWidth {
  const result = { min: Infinity, max: 0 };
  for (const { elements } of alternatives) {
    let min = 0;
    let max = 0;
    for (const item of elements) {
      const width = elementWidth(item);
      min += width.min;
      max += width.max;
    }
    result.min = Math.min(result.min, min);
    result.max = Math.max(result.max, max);
  }
  return result;
}

function elementWidth(element: AST.Element): MatchWidth {
  switch (element.type) {
    case 'Group':
    case 'CapturingGroup': {
      return alternativesWidth(element.alternatives);
    }
    case 'Assertion': {
      return { min: 0, max: 0 };
    }
    case 'Backreference': {
      return { min: 0, max: Infinity };
    }
    case 'Quantifier': {
      if (element.max === 0) return { min: 0, max: 0 };
      const width = elementWidth(element.element);
      return { min: width.min * element.min, max: width.max === 0 ? 0 : width.max * element.max };
    }
    default: {
      return { min: 1, max: 1 };
    }
  }
}

function modified(context: Context, modifiers: AST.Modifiers): Context {
  const result = { ...context };
  for (const [flags, value] of [
    [modifiers.add, true],
    [modifiers.remove, false],
  ] as const) {
    if (!flags) continue;
    if (flags.ignoreCase) result.ignoreCase = value;
    if (flags.multiline) result.multiLine = value;
    if (flags.dotAll) result.dotAll = value;
  }
  return result;
}

function collectGroups(node: AST.Node, groups: AST.CapturingGroup[]): void {
  if (node.type === 'CapturingGroup') groups.push(node);
  for (const child of childrenOf(node)) collectGroups(child, groups);
}

function childrenOf(node: AST.Node): readonly AST.Node[] {
  switch (node.type) {
    case 'Pattern':
    case 'Group':
    case 'CapturingGroup': {
      return node.alternatives;
    }
    case 'Assertion': {
      return node.kind === 'lookahead' || node.kind === 'lookbehind' ? node.alternatives : [];
    }
    case 'Alternative': {
      return node.elements;
    }
    case 'Quantifier': {
      return [node.element];
    }
    default: {
      return [];
    }
  }
}

function isTrailingSurrogateLiteral(codePoint: number, flags: RegExpFlags): boolean {
  return flags.unicodeSets === true && codePoint >= 0xdc_00 && codePoint <= 0xdf_ff;
}

function flagsOf(context: RegExpFlags): string {
  const unicode = context.unicodeSets ? 'v' : context.unicode ? 'u' : '';
  return `${context.ignoreCase ? 'i' : ''}${context.multiLine ? 'm' : ''}${unicode}${context.dotAll ? 's' : ''}`;
}

function atomTest(source: string, context: Context, codeUnits: boolean): CharTest {
  const { backward } = context;
  const test = hostTest(source, context, backward, codeUnits);
  if (!context.javaPattern || !context.ignoreCase) return test;
  const asciiWords = source.replaceAll(/\\([wW])/g, (_, word: string) =>
    word === 'w' ? String.raw`\d` : String.raw`\D`
  );
  if (asciiWords === source) return test;
  const other = hostTest(asciiWords, context, backward, codeUnits);
  return (input, position) => {
    // These are the two added word characters in ECMAScript's Unicode case-insensitive mode. Neither is a digit.
    const point = codeUnitAt(input, backward ? position - 1 : position);
    return (point === 0x1_7f || point === 0x21_2a ? other : test)(input, position);
  };
}

/** A test of one atom by a sticky host RegExp of that atom alone, which matches at most one character. */
// code-gauge-allow functionCognitiveComplexity -- Bilateral character matching keeps anchors and UTF-16 cursor movement in the same place.
function hostTest(source: string, flags: RegExpFlags, backward: boolean, codeUnits = false): CharTest {
  if (codeUnits) return codeUnitTest(source, flags, backward);
  const regex = new RegExp(source, `${flagsOf(flags)}y`);
  const forward = (input: string, position: number): number => {
    // Java starts at the requested UTF-16 offset. A Unicode sticky RegExp otherwise rewinds inside a pair.
    if (flags.unicodeSets && isSurrogatePairAt(input, position - 1)) {
      regex.lastIndex = 0;
      return regex.test(input.charAt(position)) ? position + 1 : -1;
    }
    regex.lastIndex = position;
    return regex.test(input) ? regex.lastIndex : -1;
  };
  if (!backward) return forward;
  return (input, position) => {
    if (position === 0) return -1;
    const start = flags.unicode && isSurrogatePairAt(input, position - 2) ? position - 2 : position - 1;
    return forward(input, start) === position ? start : -1;
  };
}

/** A test of one atom on one code unit alone, which is a lone surrogate when it is half of a pair. */
function codeUnitTest(source: string, flags: RegExpFlags, backward: boolean): CharTest {
  const regex = new RegExp(source, `${flagsOf(flags)}y`);
  const matchesAt = (input: string, position: number): boolean => {
    regex.lastIndex = 0;
    return position >= 0 && position < input.length && regex.test(input.charAt(position)) && regex.lastIndex === 1;
  };
  return backward
    ? (input, position) => (matchesAt(input, position - 1) ? position - 1 : -1)
    : (input, position) => (matchesAt(input, position) ? position + 1 : -1);
}

function literalTest(codePoint: number, unicode: boolean, backward: boolean): CharTest {
  const width = codePoint > 0xff_ff ? 2 : 1;
  const matchesAt = (input: string, start: number): boolean => {
    if (!unicode) return codeUnitAt(input, start) === codePoint;
    // In Unicode mode the input is code points, so a lone surrogate does not match half of a pair.
    if (width === 1 && (isSurrogatePairAt(input, start) || isSurrogatePairAt(input, start - 1))) return false;
    return input.codePointAt(start) === codePoint;
  };
  if (backward) {
    return (input, position) => {
      const start = position - width;
      return start >= 0 && matchesAt(input, start) ? start : -1;
    };
  }
  return (input, position) => (position + width <= input.length && matchesAt(input, position) ? position + width : -1);
}

/** Whether two code units (code points, in Unicode mode) canonicalize alike, as `/a/i` matching `b` tells. */
function caseInsensitiveEqual(unicode: boolean, javaPattern: boolean): (a: number, b: number) => boolean {
  const cache = new Map<number, RegExp>();
  return (a, b) => {
    if (a === b) return true;
    if (javaPattern && unicode && JVM_I_CASE_VARIANTS.includes(a) && JVM_I_CASE_VARIANTS.includes(b)) return true;
    let regex = cache.get(a);
    if (!regex) {
      regex = unicode
        ? new RegExp(String.raw`^\u{${a.toString(16)}}$`, 'iu')
        : new RegExp(String.raw`^\u${a.toString(16).padStart(4, '0')}$`, 'i');
      cache.set(a, regex);
    }
    return regex.test(String.fromCodePoint(b));
  };
}

function asciiCaseInsensitiveEqual(a: number, b: number): boolean {
  const lower = a | 0x20;
  return a === b || (lower >= 0x61 && lower <= 0x7a && lower === (b | 0x20));
}

/** A UTF-16 code unit, which non-Unicode patterns and line terminators read. */
function codeUnitAt(text: string, position: number): number {
  // oxlint-disable-next-line unicorn/prefer-code-point -- Patterns outside Unicode mode match UTF-16 code units.
  return text.charCodeAt(position);
}

/** Whether two spans of the input read alike, character by character, under `equal`. */
function sameText(
  input: string,
  from: number,
  start: number,
  length: number,
  unicode: boolean,
  equal: (a: number, b: number) => boolean
): boolean {
  for (let offset = 0; offset < length;) {
    const expected = unicode ? (input.codePointAt(from + offset) as number) : codeUnitAt(input, from + offset);
    const actual = unicode ? (input.codePointAt(start + offset) as number) : codeUnitAt(input, start + offset);
    if (!equal(expected, actual)) return false;
    offset += expected > 0xff_ff ? 2 : 1;
  }
  return true;
}

function isLineTerminator(code: number): boolean {
  return code === 0x0a || code === 0x0d || code === 0x20_28 || code === 0x20_29;
}

export function isSurrogatePairAt(input: string, position: number): boolean {
  if (position < 0 || position + 1 >= input.length) return false;
  const high = codeUnitAt(input, position);
  const low = codeUnitAt(input, position + 1);
  return high >= 0xd8_00 && high <= 0xdb_ff && low >= 0xdc_00 && low <= 0xdf_ff;
}

class Machine {
  registers: number[];
  private readonly trail: number[] = [];
  private position = 0;

  constructor(
    private readonly compiled: CompiledRegExp,
    private readonly input: string,
    private readonly charge: () => void
  ) {
    this.registers = Array.from({ length: compiled.registerCount }, () => -1);
  }

  /** The spans of groups 1 and on after a match. */
  groupSpans(): ([number, number] | undefined)[] {
    const spans: ([number, number] | undefined)[] = [];
    for (let group = 1; group <= this.compiled.groupCount; group++) {
      const from = this.registers[2 * group];
      const to = this.registers[2 * group + 1];
      spans.push(from >= 0 && to >= 0 ? [from, to] : undefined);
    }
    return spans;
  }

  /** Matches from one start position, giving the end or -1. */
  attempt(start: number): number {
    this.registers.fill(-1);
    this.trail.length = 0;
    return this.run(0, start);
  }

  private run(startPc: number, startPosition: number, requiredEnd?: number): number {
    const { program } = this.compiled;
    const base = this.trail.length;
    /** Triples of the pc, the position, and the trail's length to resume from. */
    const choices: number[] = [];
    let pc = startPc;
    this.position = startPosition;
    for (;;) {
      this.charge();
      const instruction = program[pc];
      if (instruction.op === 'succeed') {
        if (requiredEnd === undefined || this.position === requiredEnd) return this.position;
        pc = -1;
      } else {
        pc = this.step(instruction, pc, choices);
      }
      if (pc >= 0) continue;
      if (choices.length === 0) {
        this.undo(base);
        return -1;
      }
      const mark = choices.pop() as number;
      this.position = choices.pop() as number;
      pc = choices.pop() as number;
      this.undo(mark);
    }
  }

  /** Runs one instruction, giving the next pc or -1 to backtrack. */
  // code-gauge-allow functionNcss -- The machine's dispatch, one case per instruction.
  private step(instruction: Exclude<Instruction, { op: 'succeed' }>, pc: number, choices: number[]): number {
    const { registers, position } = this;
    switch (instruction.op) {
      case 'char': {
        return this.advanceTo(instruction.test(this.input, position), pc);
      }
      case 'backref': {
        return this.advanceTo(this.backreference(instruction, position), pc);
      }
      case 'split': {
        choices.push(instruction.second, position, this.trail.length);
        return instruction.first;
      }
      case 'jump': {
        return instruction.to;
      }
      case 'save': {
        this.set(instruction.register, position);
        return pc + 1;
      }
      case 'saveCapture': {
        this.set(instruction.start, registers[instruction.pendingStart]);
        this.set(instruction.end, position);
        return pc + 1;
      }
      case 'assert': {
        return instruction.test(this.input, position) ? pc + 1 : -1;
      }
      case 'look': {
        const mark = this.trail.length;
        const { forward } = instruction;
        const matched = forward ? this.lookBehind(pc + 1, position, forward) : this.run(pc + 1, position) >= 0;
        this.position = position;
        if (matched !== instruction.negative) return instruction.next;
        this.undo(mark);
        return -1;
      }
      case 'loopInit': {
        this.set(instruction.count, 0);
        return pc + 1;
      }
      case 'loop': {
        return this.decide(instruction, choices);
      }
      case 'loopEnter': {
        for (let register = instruction.firstRegister; register < instruction.endRegister; register++) {
          if (registers[register] !== -1) this.set(register, -1);
        }
        this.set(instruction.start, position);
        return pc + 1;
      }
      case 'loopEnd': {
        const count = registers[instruction.count];
        if (count >= instruction.min && position === registers[instruction.start]) return instruction.emptyExit;
        this.set(instruction.count, count + 1);
        return instruction.decide;
      }
    }
  }

  private lookBehind(pc: number, end: number, { min, max, byCodePoint }: LookbehindSearch): boolean {
    const first = byCodePoint ? 0 : min;
    let start = end - first;
    for (let distance = first; start >= 0 && distance <= max; distance++) {
      this.charge();
      if (distance >= min && this.run(pc, start, end) >= 0) return true;
      start -= byCodePoint && isSurrogatePairAt(this.input, start - 2) ? 2 : 1;
    }
    return false;
  }

  private advanceTo(next: number, pc: number): number {
    if (next < 0) return -1;
    this.position = next;
    return pc + 1;
  }

  /** Whether a loop runs another iteration: required below its minimum, a choice between its minimum and maximum. */
  private decide(instruction: Extract<Instruction, { op: 'loop' }>, choices: number[]): number {
    const count = this.registers[instruction.count];
    if (count < instruction.min) return instruction.enter;
    if (count >= instruction.max) return instruction.exit;
    const [first, second] = instruction.greedy
      ? [instruction.enter, instruction.exit]
      : [instruction.exit, instruction.enter];
    choices.push(second, this.position, this.trail.length);
    return first;
  }

  private backreference(instruction: Extract<Instruction, { op: 'backref' }>, position: number): number {
    const { registers, input } = this;
    const group = instruction.groups.find((number) => registers[2 * number] >= 0 && registers[2 * number + 1] >= 0);
    if (group === undefined) return this.compiled.javaPattern ? -1 : position;
    const from = registers[2 * group];
    const length = registers[2 * group + 1] - from;
    const start = instruction.backward ? position - length : position;
    if (start < 0 || start + length > input.length) return -1;
    if (!sameText(input, from, start, length, this.compiled.unicode, instruction.equal)) return -1;
    return instruction.backward ? start : start + length;
  }

  private set(register: number, value: number): void {
    this.trail.push(register, this.registers[register]);
    this.registers[register] = value;
  }

  private undo(length: number): void {
    const { trail, registers } = this;
    while (trail.length > length) {
      const value = trail.pop() as number;
      registers[trail.pop() as number] = value;
    }
  }
}
