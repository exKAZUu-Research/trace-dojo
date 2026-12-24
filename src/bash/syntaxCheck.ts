// code-gauge-allow-file fileNcss -- Single source-aware Bash validator and span analyzer over mutual-recursion shell grammar rules.
/**
 * Clean-room pre-execution Bash syntax validator and source-span analyzer from POSIX.1-2017 XCU §2.3/§2.10 and
 * GNU Bash Reference Manual §3.2–3.4. Owns syntax diagnostics, contextual literal-quote offsets, deferred backquote
 * diagnostics, and deferred balanced arithmetic/subscript spans in one pass for tree-sitter CST conversion.
 */
import type { Node } from '@willbooster/web-tree-sitter';

import { CompileError } from '../interpreter/diagnostics';
import { isHostStackOverflow } from '../interpreter/limits';
import type { LanguageParser } from '../interpreter/treeSitter';
import { skipSubscript } from './arithmetic';
import type { BackquoteSyntaxError } from './ast';
import { parseConditional, trailingLineToken } from './conditionalSyntax';
import { formatSyntaxToken, syntaxErrorMessage } from './syntaxErrors';
import {
  arithmeticClose,
  arithmeticEnd,
  type BashSyntaxError,
  type DeferredRegion,
  skipBalanced,
  skipBlanks,
  skipDoubleQuotedPiece,
  skipWordPiece,
  SourceText,
  SyntaxFailure,
  UnknownSyntax,
} from './syntaxWords';
import { isIdentifier } from './variables';

export interface DeferredExpansion {
  readonly slice: string;
  readonly inDouble: boolean;
}

/** Where a `{name}` before a compound command's redirection is written, and its name. */
type DescriptorVariableSpan = SourceText['descriptorVariables'][number];

export interface AnalyzedBashSource {
  readonly originalSource: string;
  readonly grammarSource: string;
  readonly deferredArithmetic: ReadonlyMap<number, string>;
  readonly deferredExpansions: ReadonlyMap<number, DeferredExpansion>;
  readonly backquoteErrors: ReadonlyMap<number, BackquoteSyntaxError>;
  /** Whether each backquoted body, by its start offset, reads extended patterns, as `extglob` may be on there. */
  readonly backquoteExtglob: ReadonlyMap<number, boolean>;
  readonly literalQuotes: ReadonlySet<number>;
  readonly declarationFunctionStarts: ReadonlySet<number>;
  /**
   * The variable of each `{name}` before a compound command's redirection, by the offset where the redirection starts
   * in `grammarSource`, which holds a descriptor number of the same length in its place.
   */
  readonly descriptorVariables: ReadonlyMap<number, string>;
  /** The rows of extended patterns that Bash reads as such only if a `shopt -s extglob` that may not run did. */
  readonly uncertainExtglobRows: ReadonlySet<number>;
}

/** Validates `source` and builds the single source-aware span and deferred-error map for `Converter`. */
export function analyzeBashSource(parser: LanguageParser, source: string, initialExtglob = false): AnalyzedBashSource {
  const checked = checkBashSyntax(source, initialExtglob);
  if (checked.error && checked.error !== 'unknown') {
    throw new CompileError([{ row: checked.error.row, message: syntaxErrorMessage(checked.error.text) }]);
  }
  const backquotes = analyzeBackquotes(source, checked.backquotes, checked.heredocBackquotes);
  const descriptorVariables = [...checked.descriptorVariables, ...backquotes.descriptorVariables];
  const literalQuotes = new Set([...checked.literalSingleQuotes, ...backquotes.literalSingleQuotes]);
  const declarationFunctionStarts = new Set([
    ...checked.declarationFunctionStarts,
    ...backquotes.declarationFunctionStarts,
  ]);
  const withDescriptors = maskDescriptorVariables(backquotes.source, descriptorVariables);
  const normalized = applySourceNormalizations(withDescriptors, literalQuotes, declarationFunctionStarts);
  const regions = sortDeferredRegions([...checked.arithmeticRegions, ...backquotes.arithmeticRegions]);
  const { grammarSource, deferredArithmetic, deferredExpansions } = resolveDeferredArithmeticRegions(
    parser,
    normalized,
    source,
    regions
  );
  return {
    originalSource: source,
    grammarSource,
    deferredArithmetic,
    deferredExpansions,
    backquoteErrors: backquotes.errors,
    backquoteExtglob: new Map(checked.backquoteStates.map(({ start, extglob }) => [start, extglob])),
    literalQuotes,
    declarationFunctionStarts,
    descriptorVariables: new Map(descriptorVariables.map(({ start, name }) => [start, name])),
    uncertainExtglobRows: new Set(checked.uncertainExtglobRows),
  };
}

/**
 * Writes a descriptor number in place of each `{name}` before a compound command's redirection, which the grammar
 * reads only after a simple command, so that it parses the redirection, which the converter gives the name back.
 */
function maskDescriptorVariables(source: string, spans: readonly { start: number; end: number }[]): string {
  let out = source;
  for (const { start, end } of spans) out = `${out.slice(0, start)}${'9'.repeat(end - start)}${out.slice(end)}`;
  return out;
}

export function checkBashSyntax(
  source: string,
  initialExtglob = false
): {
  error: BashSyntaxError | 'unknown' | undefined;
  backquotes: { start: number; end: number; extglob: boolean }[];
  backquoteStates: { start: number; extglob: boolean }[];
  heredocBackquotes: { start: number; end: number; extglob: boolean }[];
  literalSingleQuotes: number[];
  declarationFunctionStarts: number[];
  arithmeticRegions: DeferredRegion[];
  descriptorVariables: DescriptorVariableSpan[];
  uncertainExtglobRows: number[];
} {
  const text = createValidatorSourceText(source, initialExtglob);
  return {
    error: detectSyntaxError(text),
    backquotes: text.backquotes,
    backquoteStates: text.backquoteStates,
    heredocBackquotes: text.heredocBackquotes,
    literalSingleQuotes: text.literalSingleQuotes,
    declarationFunctionStarts: text.declarationFunctionStarts,
    arithmeticRegions: text.arithmeticRegions,
    descriptorVariables: text.descriptorVariables,
    uncertainExtglobRows: text.uncertainExtglobRows,
  };
}

/** Inspects an unescaped backquoted body at `row` for runtime syntax errors. */
export function inspectUnescapedBackquoteBody(
  body: string,
  row: number,
  extglob = false
): BackquoteSyntaxError | undefined {
  const text = `${'\n'.repeat(row)}${body}\n`;
  const { error } = checkBashSyntax(text, extglob);
  if (!error || error === 'unknown') return undefined;
  const messages = error.near === undefined ? [error.text] : [error.text, `syntax error near \`${error.near}'`];
  const shows = (messages.at(-1) as string).startsWith('syntax error near');
  return { row: error.row, messages, ...(shows ? { line: text.split('\n')[error.row] } : {}) };
}

function analyzeBackquotes(
  source: string,
  backquotes: readonly { start: number; end: number; extglob: boolean }[],
  heredocBackquotes: readonly { start: number; end: number; extglob: boolean }[] = []
): {
  source: string;
  errors: Map<number, BackquoteSyntaxError>;
  literalSingleQuotes: number[];
  declarationFunctionStarts: number[];
  arithmeticRegions: DeferredRegion[];
  descriptorVariables: DescriptorVariableSpan[];
} {
  const errors = new Map<number, BackquoteSyntaxError>();
  const literalSingleQuotes: number[] = [];
  const declarationFunctionStarts: number[] = [];
  const arithmeticRegions: DeferredRegion[] = [];
  const descriptorVariables: DescriptorVariableSpan[] = [];
  let normalized = source;
  // A here-document's backquote takes part only through its syntax error, kept on the substitution with its body
  // blanked as for any backquote; its other spans were taken when its here-document was read.
  for (const { start, end, extglob } of heredocBackquotes) {
    const { error } = inspectBackquoteSpan(source, start, end, extglob);
    if (!error) continue;
    errors.set(start, { ...error, heredocBodyRow: source.slice(0, start).split('\n').length - 1 });
    normalized = blankBackquoteBody(normalized, start, end);
  }
  for (const { start, end, extglob } of backquotes) {
    const inspected = inspectBackquoteSpan(source, start, end, extglob);
    if (inspected.error) {
      errors.set(start, inspected.error);
      normalized = blankBackquoteBody(normalized, start, end);
    } else {
      literalSingleQuotes.push(...inspected.quoteOffsets);
      declarationFunctionStarts.push(...inspected.fnStarts);
      arithmeticRegions.push(...inspected.arithmeticRegions);
      descriptorVariables.push(...inspected.descriptorVariables);
    }
  }
  return {
    source: normalized,
    errors,
    literalSingleQuotes,
    declarationFunctionStarts,
    arithmeticRegions,
    descriptorVariables,
  };
}

/** Blanks a backquoted body with a syntax error, keeping its lines, so the grammar reads the program around it. */
function blankBackquoteBody(source: string, start: number, end: number): string {
  return `${source.slice(0, start + 1)}${source.slice(start + 1, end - 1).replaceAll(/[^\n]/g, ' ')}${source.slice(end - 1)}`;
}

function inspectBackquoteSpan(
  source: string,
  start: number,
  end: number,
  extglob: boolean
): {
  error?: BackquoteSyntaxError;
  quoteOffsets: number[];
  fnStarts: number[];
  arithmeticRegions: DeferredRegion[];
  descriptorVariables: DescriptorVariableSpan[];
} {
  let body = '';
  const bodyOffsets: number[] = [];
  for (let i = start + 1; i < end - 1; i++) {
    if (source[i] === '\\' && i + 1 < end - 1 && '$`\\'.includes(source[i + 1])) i++;
    bodyOffsets.push(i);
    body += source[i];
  }
  bodyOffsets.push(end - 1);
  const row = source.slice(0, start).split('\n').length - 1;
  const pad = '\n'.repeat(row);
  const padded = `${pad}${body}\n`;
  const checked = checkBashSyntax(padded, extglob);
  if (checked.error && checked.error !== 'unknown') {
    return {
      error: inspectUnescapedBackquoteBody(body, row, extglob),
      quoteOffsets: [],
      fnStarts: [],
      arithmeticRegions: [],
      descriptorVariables: [],
    };
  }
  const nested = analyzeBackquotes(padded, checked.backquotes);
  const mapOffset = (idx: number): number | undefined => {
    const rel = idx - pad.length;
    return rel >= 0 && rel < bodyOffsets.length ? bodyOffsets[rel] : undefined;
  };
  const mapOffsets = (a: readonly number[], b: readonly number[]): number[] =>
    [...a, ...b].map(mapOffset).filter((v): v is number => v !== undefined);
  const quoteOffsets = mapOffsets(checked.literalSingleQuotes, nested.literalSingleQuotes);
  const fnStarts = mapOffsets(checked.declarationFunctionStarts, nested.declarationFunctionStarts);
  const arithmeticRegions = [...checked.arithmeticRegions, ...nested.arithmeticRegions]
    .map((r) => mapDeferredRegion(r, mapOffset))
    .filter((r): r is DeferredRegion => r !== undefined);
  const descriptorVariables = [...checked.descriptorVariables, ...nested.descriptorVariables].flatMap((span) => {
    const start = mapOffset(span.start);
    const last = mapOffset(span.end - 1);
    return start === undefined || last === undefined ? [] : [{ start, end: last + 1, name: span.name }];
  });
  return { quoteOffsets, fnStarts, arithmeticRegions, descriptorVariables };
}

function mapDeferredRegion(
  region: DeferredRegion,
  mapOffset: (idx: number) => number | undefined
): DeferredRegion | undefined {
  const openStart = mapOffset(region.openStart);
  const start = mapOffset(region.start);
  const end = mapOffset(region.end);
  const closeEnd = mapOffset(region.closeEnd);
  if (openStart === undefined || start === undefined || end === undefined || closeEnd === undefined) return undefined;
  return {
    opener: region.opener,
    openStart,
    start,
    end,
    closeEnd,
    keepsSemicolons: region.keepsSemicolons,
    ...(region.inDouble ? { inDouble: true } : {}),
  };
}

function sortDeferredRegions(regions: readonly DeferredRegion[]): DeferredRegion[] {
  return regions.toSorted((a, b) => {
    const aIsBrace = a.opener === '${' ? 1 : 0;
    const bIsBrace = b.opener === '${' ? 1 : 0;
    if (aIsBrace !== bIsBrace) return aIsBrace - bIsBrace;
    if (aIsBrace === 1) {
      const spanDiff = a.closeEnd - a.openStart - (b.closeEnd - b.openStart);
      if (spanDiff !== 0) return spanDiff;
    }
    return a.openStart - b.openStart;
  });
}

function applySourceNormalizations(
  source: string,
  quoteOffsets: ReadonlySet<number>,
  fnStarts: ReadonlySet<number>
): string {
  if (quoteOffsets.size === 0 && fnStarts.size === 0) return source;
  let out = '';
  for (let i = 0; i < source.length; i++) {
    out += quoteOffsets.has(i) ? '\u001F' : fnStarts.has(i) ? '_' : source[i];
  }
  return out;
}

function resolveDeferredArithmeticRegions(
  parser: LanguageParser,
  source: string,
  originalSource: string,
  regions: readonly DeferredRegion[]
): {
  grammarSource: string;
  deferredArithmetic: Map<number, string>;
  deferredExpansions: Map<number, DeferredExpansion>;
} {
  const deferredArithmetic = new Map<number, string>();
  const deferredExpansions = new Map<number, DeferredExpansion>();
  if (regions.length === 0) return { grammarSource: source, deferredArithmetic, deferredExpansions };
  let text = source;
  for (;;) {
    const tree = parser.parse(text);
    if (!tree) throw new Error('The parser returned no tree');
    try {
      const failing = findFirstFailingRegion(tree.rootNode, regions, deferredArithmetic, deferredExpansions);
      if (!failing) break;
      text = maskFailingRegion(text, source, originalSource, failing, deferredArithmetic, deferredExpansions);
    } finally {
      tree.delete();
    }
  }
  return { grammarSource: text, deferredArithmetic, deferredExpansions };
}

function maskFailingRegion(
  text: string,
  source: string,
  originalSource: string,
  failing: DeferredRegion,
  deferredArithmetic: Map<number, string>,
  deferredExpansions: Map<number, DeferredExpansion>
): string {
  if (failing.opener === '${') {
    if (deferredExpansions.has(failing.openStart)) {
      throw new Error(`Deferred expansion region at ${failing.openStart} was selected twice`);
    }
    deferredExpansions.set(failing.openStart, {
      slice: originalSource.slice(failing.openStart, failing.closeEnd),
      inDouble: Boolean(failing.inDouble),
    });
    const masked = text.slice(failing.start, failing.end).replaceAll(/[^\n]/g, '_');
    return text.slice(0, failing.start) + masked + text.slice(failing.end);
  }
  if (deferredArithmetic.has(failing.start)) {
    throw new Error(`Deferred arithmetic region at ${failing.start} was selected twice`);
  }
  const original = source.slice(failing.start, failing.end);
  deferredArithmetic.set(failing.start, original);
  const blank = blankDeferredSlice(original, failing.keepsSemicolons);
  return text.slice(0, failing.start) + blank + text.slice(failing.end);
}

function findFirstFailingRegion(
  root: Node,
  regions: readonly DeferredRegion[],
  deferredArithmetic: ReadonlyMap<number, string>,
  deferredExpansions: ReadonlyMap<number, DeferredExpansion>
): DeferredRegion | undefined {
  const errors = root.hasError ? nonBenignCstErrors(root) : [];
  for (const region of regions) {
    const alreadyDeferred =
      region.opener === '${' ? deferredExpansions.has(region.openStart) : deferredArithmetic.has(region.start);
    if (alreadyDeferred || region.end === region.start) continue;
    const misparsedSubshell =
      region.opener === '((' && root.descendantForIndex(region.openStart, region.openStart + 2)?.type !== '((';
    const fails =
      misparsedSubshell || errors.some((err) => err.startIndex <= region.closeEnd && err.endIndex >= region.openStart);
    if (fails) return region;
  }
  return undefined;
}

function nonBenignCstErrors(root: Node): Node[] {
  return collectCstErrorNodes(root).filter((node) => !isBenignEmptySubscript(node));
}

function collectCstErrorNodes(root: Node): Node[] {
  const errors: Node[] = [];
  const pending: Node[] = [root];
  while (pending.length > 0) {
    const node = pending.pop() as Node;
    if (node.isError || node.isMissing) {
      errors.push(node);
      continue;
    }
    if (!node.hasError) continue;
    let childHasError = false;
    for (const child of node.children) {
      if (child.hasError || child.isError || child.isMissing) {
        childHasError = true;
        pending.push(child);
      }
    }
    if (!childHasError) errors.push(node);
  }
  return errors;
}

function isBenignEmptySubscript(node: Node): boolean {
  return node.type === 'raw_string' && node.startIndex === node.endIndex && node.parent?.type === 'subscript';
}

function blankDeferredSlice(slice: string, keepsSemicolons: boolean): string {
  if (!keepsSemicolons) return slice.replaceAll(/[^\n]/g, ' ');
  const semis = new Set(findForHeaderSemicolons(slice));
  let out = '';
  for (let i = 0; i < slice.length; i++) out += slice[i] === '\n' || semis.has(i) ? slice[i] : ' ';
  return out;
}

/**
 * Records the `{name}` spans of the command substitutions in a here-document body, which the grammar reads as
 * commands, without checking them otherwise: Bash reports their syntax errors only when it expands the body.
 */
function collectHeredocDescriptorVariables(text: SourceText, start: number, end: number): void {
  for (let i = start; i < end;) {
    const found = text.descriptorVariables.length;
    const marks = [
      text.backquotes.length,
      text.literalSingleQuotes.length,
      text.declarationFunctionStarts.length,
      text.arithmeticRegions.length,
      text.uncertainExtglobRows.length,
    ];
    const pieceStart = i;
    try {
      i = skipDoubleQuotedPiece(text, i);
      // A backquoted body is read apart from the program's, so its spans are mapped back from that reading.
      for (const { start: open, end: close, extglob } of text.backquotes.slice(marks[0])) {
        text.descriptorVariables.push(...inspectBackquoteSpan(text.source, open, close, extglob).descriptorVariables);
      }
    } catch (error) {
      if (!(error instanceof SyntaxFailure || error instanceof UnknownSyntax)) throw error;
      text.descriptorVariables.length = found;
      i = pieceStart + 1;
    }
    text.heredocBackquotes.push(...text.backquotes.slice(marks[0]));
    text.backquotes.length = marks[0];
    text.literalSingleQuotes.length = marks[1];
    text.declarationFunctionStarts.length = marks[2];
    text.arithmeticRegions.length = marks[3];
    text.uncertainExtglobRows.length = marks[4];
  }
}

export function createValidatorSourceText(source: string, initialExtglob = false): SourceText {
  const text = new SourceText(source);
  // A text read apart from the program, as a trap action or a backquoted body is, starts with the `extglob` in effect
  // where Bash reads it.
  text.readingExtglob = { on: initialExtglob, uncertain: false };
  // A `$( )`'s own `shopt` lines change what it reads but not the line around it; a `${ ...; }` runs in this shell,
  // so what it may set is left for the lines after the line holding it.
  const keepingExtglob = (read: () => number): number => {
    const saved = text.readingExtglob;
    try {
      return read();
    } finally {
      text.readingExtglob = saved;
    }
  };
  text.parseSubstitution = (start) =>
    keepingExtglob(() => new ShellGrammarValidator(text, start, true).validateSubstitution());
  text.parseBraceSubstitution = (start) =>
    keepingExtglob(() => {
      const validator = new ShellGrammarValidator(text, start, true, true);
      const end = validator.validateBraceSubstitution();
      text.currentShellExtglob.push(...validator.extglobValuesAfter());
      return end;
    });
  return text;
}

export function findForHeaderSemicolons(source: string, start = 0, end = source.length): number[] {
  const text = createValidatorSourceText(source);
  try {
    return forHeaderSemicolons(text, start, end);
  } catch {
    return [];
  }
}

function detectSyntaxError(text: SourceText): BashSyntaxError | 'unknown' | undefined {
  try {
    new ShellGrammarValidator(text, 0, false).validateScript();
    return undefined;
  } catch (error) {
    if (error instanceof SyntaxFailure) return { row: error.row, text: error.text, near: error.near };
    if (error instanceof UnknownSyntax || error instanceof RangeError || isHostStackOverflow(error)) return 'unknown';
    throw error;
  }
}

type ShellTokenKind = 'word' | 'ioNumber' | 'operator' | 'newline' | 'eof';

interface ShellToken {
  kind: ShellTokenKind;
  value: string;
  row: number;
  start: number;
  end: number;
  quoted: boolean;
}

const SHELL_OPERATORS = [
  ';;&',
  ';;',
  ';&',
  '&&',
  '&>>',
  '&>',
  '||',
  '|&',
  '<<<',
  '<<-',
  '<<',
  '<&',
  '<>',
  '>>',
  '>&',
  '>|',
  '((',
  ';',
  '&',
  '|',
  '<',
  '>',
  '(',
  ')',
];
const REDIRECTION_OPERATORS = new Set(['<', '>', '>>', '<>', '>|', '&>', '&>>', '<&', '>&', '<<<', '<<', '<<-']);
const WORD_BREAK_CHARS = new Set([' ', '\t', '\n', ';', '&', '|', '<', '>', '(', ')']);
const DECLARATION_NAMES = new Set(['declare', 'typeset', 'local', 'export', 'readonly']);

/** Whether `token` is `{name}` written right before a redirection operator, as in `{fd}>file`. */
function isDescriptorVariableWord(token: ShellToken, source: string): boolean {
  return (
    token.kind === 'word' &&
    !token.quoted &&
    /^\{[A-Za-z_]\w*(?:\[[^\]]*\])?\}$/.test(token.value) &&
    (source[token.end] === '<' || source[token.end] === '>')
  );
}

function isAssignmentWord(word: string): boolean {
  const open = word.indexOf('[');
  const eq = word.indexOf('=');
  if (eq <= 0) return false;
  if (open === -1 || open > eq) {
    return isIdentifier(word.slice(0, word[eq - 1] === '+' ? eq - 1 : eq));
  }
  if (!isIdentifier(word.slice(0, open))) return false;
  const close = skipSubscript(word, open);
  return close < word.length && (word.startsWith('=', close + 1) || word.startsWith('+=', close + 1));
}

function isCompoundAssignmentPrefix(prefix: string): boolean {
  if (!prefix.endsWith('=')) return false;
  const lhs = prefix.slice(0, prefix.endsWith('+=') ? -2 : -1);
  if (isIdentifier(lhs)) return true;
  const open = lhs.indexOf('[');
  return open > 0 && isIdentifier(lhs.slice(0, open)) && skipSubscript(lhs, open) === lhs.length - 1;
}

type WordContext = 'command' | 'declaration' | 'argument';

/** Whether a compound command starts at `index`, past blanks and line continuations, which makes the word before it a coprocess's name. */
function startsCompoundCommand(source: string, index: number): boolean {
  const compound = /(?:[ \t]|\\\n)*(?:[{(]|\[\[|(?:if|while|until|for|case|select)(?![^\s;&|<>()]))/y;
  compound.lastIndex = index;
  return compound.test(source);
}

/** The names through which `shopt` runs, which a function of the same name would take the call from. */
const SHOPT_DISPATCHERS = new Set(['shopt', 'command', 'builtin']);

/**
 * What a simple command's words set `extglob` to, as `shopt -s extglob` or `shopt -u extglob` does, written with
 * quotes, grouped flags such as `-sq`, or after `builtin` or `command`; uncertain when an operand that expands may
 * name it.
 */
function extglobSetBy(written: readonly string[]): { on: boolean; uncertain: boolean } | undefined {
  const words = written.map((word) => word.replaceAll(/['"\\]/g, ''));
  while (words[0] === 'builtin' || words[0] === 'command') words.shift();
  if (words[0] !== 'shopt') return undefined;
  let flags = '';
  let index = 1;
  for (; index < words.length && /^-[a-z]+$/.test(words[index]); index++) flags += words[index].slice(1);
  if (words[index] === '--') index++;
  // With `-o`, `shopt` names `set -o` options, of which `extglob` is none, so it changes nothing.
  if (flags.includes('o') || flags.includes('s') === flags.includes('u')) return undefined;
  const operands = words.slice(index);
  if (operands.includes('extglob')) return { on: flags.includes('s'), uncertain: false };
  // An operand that expands, such as `$name`, may name `extglob`, which only the run can tell.
  if (operands.some((operand) => /[$`]/.test(operand))) return { on: flags.includes('s'), uncertain: true };
  return undefined;
}

/** Whether the text before `index`, past blanks, ends a command, so that a word at `index` starts one. */
function endsCommand(source: string, index: number): boolean {
  let i = index - 1;
  while (i >= 0 && (source[i] === ' ' || source[i] === '\t')) i--;
  return i >= 0 && ';&|\n'.includes(source[i]);
}

class ShellTokenStream {
  /**
   * Whether `shopt -s extglob` ran before the line being read, which makes `@(...)` and the other extended patterns
   * part of a word, as Bash reads each line of a script after running the ones before it.
   */
  extglob = false;
  /** Whether `extglob` is on only if a `shopt` that may not have run did, which the run checks. */
  extglobUncertain = false;
  private pendingHeredocSpec: { stripLeadingTabs: boolean } | undefined;
  private readonly queuedHeredocs: { endMarker: string; stripLeadingTabs: boolean; expands: boolean }[] = [];

  constructor(
    private readonly text: SourceText,
    public position: number,
    /** Whether a `}` that starts a command ends the list, even with a word right after it, as in `"${ f; }"`. */
    private readonly closesBrace = false,
    /** Whether a `)` closes the list being read, as in `$( )`, which also ends a here-document on its delimiter line. */
    private readonly closesParen = false
  ) {}

  readNext(context: WordContext): ShellToken {
    const { source } = this.text;
    this.position = skipBlanks(source, this.position);
    const start = this.position;
    const row = this.text.rowAt(start);
    if (start >= source.length) return this.makeToken('eof', '', row, start, false);
    const ch = source[start];
    if (this.closesBrace && ch === '}' && endsCommand(source, start)) {
      this.position++;
      return this.makeToken('word', '}', row, start, false);
    }
    if (ch === '\n') {
      this.position++;
      this.consumeQueuedHeredocs();
      return this.makeToken('newline', '\n', row, start, false);
    }
    if ((ch === '<' || ch === '>') && source[start + 1] === '(') return this.scanWord(context);
    const op = SHELL_OPERATORS.find((candidate) => source.startsWith(candidate, start));
    if (op) {
      if (op === '<<' || op === '<<-') this.pendingHeredocSpec = { stripLeadingTabs: op === '<<-' };
      this.position += op.length;
      return this.makeToken('operator', op, row, start, false);
    }
    const word = this.scanWord(context);
    if (this.pendingHeredocSpec) {
      this.queuedHeredocs.push({
        endMarker: word.value.replaceAll(/\\(.)|["']/g, '$1'),
        stripLeadingTabs: this.pendingHeredocSpec.stripLeadingTabs,
        expands: !/["'\\]/.test(word.value),
      });
      this.pendingHeredocSpec = undefined;
    }
    return word;
  }

  private consumeQueuedHeredocs(): void {
    for (const { endMarker, stripLeadingTabs, expands } of this.queuedHeredocs.splice(0)) {
      const bodyStart = this.position;
      let bodyEnd = bodyStart;
      let line: string | undefined;
      for (;;) {
        const lineStart = this.position;
        line = this.consumeRawLine();
        if (line === undefined) break;
        const stripped = stripLeadingTabs ? line.replace(/^\t+/, '') : line;
        if (stripped === endMarker) break;
        // In a substitution, Bash ends the body at the delimiter followed by the `)` closing it, with a warning.
        if (this.closesParen && stripped.startsWith(endMarker) && /^[ \t]*\)/.test(stripped.slice(endMarker.length))) {
          this.position = lineStart + (line.length - stripped.length) + endMarker.length;
          break;
        }
        bodyEnd = lineStart + line.length;
      }
      if (expands) collectHeredocDescriptorVariables(this.text, bodyStart, bodyEnd);
    }
  }

  private consumeRawLine(): string | undefined {
    const { source } = this.text;
    if (this.position >= source.length) return undefined;
    const nl = source.indexOf('\n', this.position);
    const end = nl === -1 ? source.length : nl;
    const content = source.slice(this.position, end);
    this.position = nl === -1 ? end : end + 1;
    return content;
  }

  private scanWord(context: WordContext): ShellToken {
    const { source } = this.text;
    const start = this.position;
    const unclosedBrackets: number[] = [];
    let quoted = false;
    while (this.position < source.length) {
      const ch = source[this.position];
      if (this.tryScanSpecialWordSegment(start, context, ch, unclosedBrackets)) continue;
      if (this.extglob && '?*+@!'.includes(ch) && source[this.position + 1] === '(') {
        if (this.extglobUncertain) this.text.uncertainExtglobRows.push(this.text.rowAt(this.position));
        this.position = skipBalanced(this.text, this.position + 1, '(', ')');
        continue;
      }
      if (WORD_BREAK_CHARS.has(ch)) break;
      if (`'"\\\`$`.includes(ch)) quoted ||= ch !== '$';
      this.position = skipWordPiece(this.text, this.position);
    }
    for (const bracket of unclosedBrackets) this.text.literalSingleQuotes.push(bracket);
    const value = source.slice(start, this.position);
    const nextChar = source[this.position];
    const kind: ShellTokenKind = /^\d+$/.test(value) && (nextChar === '<' || nextChar === '>') ? 'ioNumber' : 'word';
    return this.makeToken(kind, value, this.text.rowAt(start), start, quoted);
  }

  // code-gauge-allow functionCognitiveComplexity -- Handles process substitutions, command subscripts, compound array bodies, line continuations, and declaration brackets.
  private tryScanSpecialWordSegment(
    start: number,
    context: WordContext,
    ch: string,
    unclosedBrackets: number[]
  ): boolean {
    const { source } = this.text;
    if ((ch === '<' || ch === '>') && source[this.position + 1] === '(') {
      this.position = this.text.parseSubstitution(this.position + 2);
      return true;
    }
    if (ch === '[' && context === 'command' && isIdentifier(source.slice(start, this.position))) {
      const close = skipSubscript(source, this.position);
      if (close < source.length) {
        const hasEquals = source.startsWith('=', close + 1) || source.startsWith('+=', close + 1);
        this.consumeSubscriptInWord(close, !hasEquals);
        return true;
      }
    }
    if (ch === '(' && context !== 'argument' && isCompoundAssignmentPrefix(source.slice(start, this.position))) {
      this.position = this.scanCompoundArrayBody(this.position);
      return true;
    }
    if (ch === '\\' && source[this.position + 1] === '\n') {
      this.position += 2;
      return true;
    }
    if (context === 'declaration' && (ch === '[' || ch === ']')) {
      if (ch === '[') unclosedBrackets.push(this.position);
      else unclosedBrackets.pop();
      this.position++;
      return true;
    }
    return false;
  }

  private consumeSubscriptInWord(close: number, maskBreaks: boolean): void {
    if (!maskBreaks) {
      this.position = skipBalanced(this.text, this.position, '[', ']');
      return;
    }
    const { source } = this.text;
    let i = this.position + 1;
    while (i < close) {
      const c = source[i];
      if (WORD_BREAK_CHARS.has(c)) {
        if (c !== '\n') this.text.literalSingleQuotes.push(i);
        i++;
      } else {
        i = skipWordPiece(this.text, i);
      }
    }
    this.position = close + 1;
  }

  private scanCompoundArrayBody(openIndex: number): number {
    const { source } = this.text;
    this.position = openIndex + 1;
    for (;;) {
      this.position = skipBlanks(source, this.position);
      if (source[this.position] === '[') {
        this.consumeBracketedCompoundElement();
        continue;
      }
      const inner = this.readNext('argument');
      if (inner.kind === 'eof') this.text.unclosed(openIndex, ')');
      if (inner.kind === 'operator' && inner.value === ')') return this.position;
      if (inner.kind === 'operator') {
        const shown = inner.value === '((' ? '(' : formatSyntaxToken(inner.value);
        this.text.fail(inner.row, `syntax error near unexpected token \`${shown}'`);
      }
    }
  }

  private consumeBracketedCompoundElement(): void {
    const { source } = this.text;
    const openStart = this.position;
    const closeEnd = skipBalanced(this.text, openStart, '[', ']');
    if (source.startsWith('+=', closeEnd) || source.startsWith('=', closeEnd)) {
      this.text.arithmeticRegions.push({
        opener: '[',
        openStart,
        start: openStart + 1,
        end: closeEnd - 1,
        closeEnd,
        keepsSemicolons: false,
      });
    }
    if (source.startsWith('+=', closeEnd)) this.position = closeEnd + 2;
    else if (source.startsWith('=', closeEnd)) this.position = closeEnd + 1;
    else this.position = closeEnd;
    if (this.position < source.length && !WORD_BREAK_CHARS.has(source[this.position])) {
      this.scanWord('argument');
    }
  }

  private makeToken(kind: ShellTokenKind, value: string, row: number, start: number, quoted: boolean): ShellToken {
    return { kind, value, row, start, end: this.position, quoted };
  }
}

const KEYWORDS = new Set([
  'if',
  'then',
  'else',
  'elif',
  'fi',
  'case',
  'esac',
  'for',
  'select',
  'while',
  'until',
  'do',
  'done',
  'in',
  'function',
  'time',
  'coproc',
  '{',
  '}',
  '!',
  '[[',
  ']]',
]);

const CONTINUATION_OR_CLOSING_KEYWORDS = new Set(['then', 'else', 'elif', 'fi', 'esac', 'do', 'done', 'in', '}', ']]']);
const CASE_CLAUSE_TERMINATORS = new Set([';;', ';&', ';;&']);

class ShellGrammarValidator {
  private readonly stream: ShellTokenStream;
  private cached: ShellToken | undefined;
  private cachedContext: WordContext = 'argument';
  /** How many subshells and coprocesses enclose the command being read. */
  private separateShellDepth = 0;
  /**
   * How many compound commands, function bodies, and `&&` or `||` lists enclose the command being read, which may
   * not run it.
   */
  private conditionalDepth = 0;
  /** How many function bodies enclose the command being read. */
  private functionDepth = 0;
  /**
   * What the commands of the line being read that run in this shell set `extglob` to, in order, whether they may not
   * run, and whether a function body holds them: those in a pipeline of several commands or a background list run in
   * subshells, so they are dropped when the pipeline or list ends.
   */
  private readonly lineExtglob: { on: boolean; uncertain: boolean; inFunction: boolean }[] = [];
  /** The values `extglob` may have when the next line is read, which the run decides when there are two. */
  private readonly possibleExtglob = new Set([false]);
  /** The values a function body sets `extglob` to, which a call may set at any later line. */
  private readonly functionExtglob = new Set<boolean>();
  private readonly activeBlocks: { keyword: string; row: number }[] = [];
  /** The symbol that closes the substitution being read: `)` for `$( )`, `}` for `${ ...; }`. */
  private readonly closer: ')' | '}';

  constructor(
    private readonly text: SourceText,
    start: number,
    private readonly insideSubstitution: boolean,
    closesBrace = false
  ) {
    this.closer = closesBrace ? '}' : ')';
    this.stream = new ShellTokenStream(text, start, closesBrace, insideSubstitution && !closesBrace);
    {
      const { on, uncertain } = text.readingExtglob;
      this.possibleExtglob.clear();
      if (on || uncertain) this.possibleExtglob.add(true);
      if (!on || uncertain) this.possibleExtglob.add(false);
      this.stream.extglob = on;
      this.stream.extglobUncertain = uncertain;
    }
  }

  validateScript(): void {
    for (;;) {
      this.consumeNewlines();
      const start = this.peek();
      if (start.kind === 'eof') return;
      this.lineExtglob.length = 0;
      this.parseList(false);
      const end = this.peek();
      if (end.kind !== 'newline' && end.kind !== 'eof') this.failUnexpected(end);
      this.applyLineExtglob();
    }
  }

  /**
   * Updates the values `extglob` may have after the line just read: a `shopt` that surely runs leaves its value and
   * those a function call may set later, one that may not run adds its value, and a function body's value may be set
   * at any line after it. The next lines read extended patterns when `extglob` may be on, and the run checks those
   * read while it may also be off.
   */
  private applyLineExtglob(): void {
    // What a `${ ...; }` of the line may set, which may not run, as the commands around it may not.
    for (const on of this.text.currentShellExtglob.splice(0)) {
      this.lineExtglob.push({ on, uncertain: true, inFunction: this.functionDepth > 0 });
    }
    for (const { on, uncertain, inFunction } of this.lineExtglob) {
      if (inFunction) this.functionExtglob.add(on);
      if (!uncertain) this.possibleExtglob.clear();
      this.possibleExtglob.add(on);
      for (const value of this.functionExtglob) this.possibleExtglob.add(value);
    }
    this.stream.extglob = this.possibleExtglob.has(true);
    this.stream.extglobUncertain = this.possibleExtglob.size > 1;
    this.text.readingExtglob = { on: this.stream.extglob, uncertain: this.stream.extglobUncertain };
  }

  validateSubstitution(): number {
    for (;;) {
      this.consumeNewlines();
      if (this.hasOperator(this.peek(), ')')) return this.advance().end;
      this.parseList(false);
      // As in a script, a list ends at a newline or at the `)` that closes the substitution; anything else, such as a
      // `(` right after a command's words, is the token Bash reports.
      const next = this.peek();
      if (next.kind !== 'newline' && !this.hasOperator(next, ')')) this.failUnexpected(next);
    }
  }

  validateBraceSubstitution(): number {
    // Bash accepts a body without commands, which expands to nothing, even where a `}` right after it starts no command,
    // as in `"${ }"`.
    const empty = /^[ \t\n]*\}/.exec(this.text.source.slice(this.stream.position));
    if (empty) {
      this.stream.position += empty[0].length;
      return this.stream.position;
    }
    this.consumeNewlines();
    if (this.hasKeyword(this.peek(), '}')) return this.advance().end;
    this.parseCompoundList();
    const end = this.peek();
    if (!this.hasKeyword(end, '}')) this.failUnexpected(end);
    return this.advance().end;
  }

  /** The values `extglob` may have once the commands read have run, those of the line being read included. */
  extglobValuesAfter(): boolean[] {
    this.applyLineExtglob();
    return [...this.possibleExtglob];
  }

  private parseCompoundList(): void {
    this.parseList(true);
  }

  private parseList(multiline: boolean): void {
    if (multiline) this.consumeNewlines();
    let listStart = this.lineExtglob.length;
    this.parsePipeline();
    for (;;) {
      const next = this.peek();
      if (this.hasOperator(next, '&&') || this.hasOperator(next, '||')) {
        this.advance();
        this.consumeNewlines();
        this.conditionally(() => this.parsePipeline());
        continue;
      }
      const isSeparator =
        this.hasOperator(next, ';') || this.hasOperator(next, '&') || (multiline && next.kind === 'newline');
      if (!isSeparator) return;
      // A list run in the background runs in a subshell.
      if (this.hasOperator(next, '&')) this.lineExtglob.length = listStart;
      this.advance();
      if (multiline) this.consumeNewlines();
      if (!this.canBeginCommand(this.peek())) return;
      listStart = this.lineExtglob.length;
      this.parsePipeline();
    }
  }

  private parsePipeline(): void {
    const first = this.peek();
    if (this.hasKeyword(first, '!')) {
      this.advance();
      this.text.nested(() => this.parsePipeline());
      return;
    }
    if (this.hasKeyword(first, 'time')) {
      this.advance();
      if (this.peek().kind === 'word' && this.peek().value === '-p') this.advance();
      const after = this.peek();
      const emptyTimed =
        after.kind === 'newline' ||
        after.kind === 'eof' ||
        this.hasOperator(after, ';') ||
        this.hasOperator(after, '&');
      if (!emptyTimed) this.parsePipeline();
      return;
    }
    const pipelineStart = this.lineExtglob.length;
    let lastStart: number | undefined;
    this.parseCommand();
    while (this.hasOperator(this.peek(), '|') || this.hasOperator(this.peek(), '|&')) {
      this.advance();
      this.consumeNewlines();
      lastStart = this.lineExtglob.length;
      this.parseCommand();
    }
    if (lastStart === undefined) return;
    // The commands of a pipeline run in subshells, except the last one under `lastpipe`, which only the run can tell.
    const last = this.lineExtglob.splice(lastStart);
    this.lineExtglob.length = pipelineStart;
    this.lineExtglob.push(...last.map((setting) => ({ ...setting, uncertain: true })));
  }

  // code-gauge-allow functionCognitiveComplexity -- Dispatches function definitions, coprocesses, compound constructs, and simple commands.
  private parseCommand(): void {
    this.text.nested(() => {
      const lead = this.peek();
      if (lead.kind === 'word' && this.isKeywordToken(lead)) {
        if (CONTINUATION_OR_CLOSING_KEYWORDS.has(lead.value)) this.failUnexpected(lead);
        if (lead.value === 'function') {
          this.parseFunctionKeywordForm();
          return;
        }
        if (lead.value === 'coproc') {
          this.advance();
          const name = this.peek();
          if (name.kind === 'word' && !this.isKeywordToken(name) && startsCompoundCommand(this.text.source, name.end)) {
            this.advance();
          }
          this.inSeparateShell(() => this.parseCommand());
          return;
        }
        this.parseCompoundWithRedirections();
        return;
      }
      if (this.hasOperator(lead, '(') || this.hasOperator(lead, '((')) {
        this.parseCompoundWithRedirections();
        return;
      }
      if (lead.kind === 'word' || lead.kind === 'ioNumber' || this.isRedirectionOperator(lead)) {
        this.parseSimpleOrFunctionDef();
        return;
      }
      this.failUnexpected(lead);
    });
  }

  private inSeparateShell(parse: () => void): void {
    this.separateShellDepth++;
    try {
      parse();
    } finally {
      this.separateShellDepth--;
    }
  }

  private conditionally(parse: () => void): void {
    this.conditionalDepth++;
    try {
      parse();
    } finally {
      this.conditionalDepth--;
    }
  }

  private parseCompoundWithRedirections(): void {
    let requiresSeparator = false;
    this.conditionally(() => {
      requiresSeparator = this.parseCompoundConstruct();
    });
    this.parseTrailingRedirections();
    const next = this.peek();
    const closesEnclosing =
      next.kind === 'word' &&
      this.isKeywordToken(next) &&
      CONTINUATION_OR_CLOSING_KEYWORDS.has(next.value) &&
      next.value !== 'in' &&
      next.value !== ']]';
    if (requiresSeparator && next.kind === 'word' && !closesEnclosing) this.failUnexpected(next);
  }

  // code-gauge-allow functionNcss -- Dispatches each compound shell construct in the grammar.
  private parseCompoundConstruct(): boolean {
    if (this.hasOperator(this.peek(), '((') && this.tryParseArithmeticConstruct()) return true;
    const lead = this.peek();
    if (this.hasOperator(lead, '(')) {
      this.inSeparateShell(() => this.parseDelimitedCompound(lead, ')'));
      return false;
    }
    if (lead.kind !== 'word' || !this.isKeywordToken(lead)) this.failUnexpected(lead);
    switch (lead.value) {
      case 'if': {
        this.parseIfConstruct(lead);
        return false;
      }
      case 'while':
      case 'until': {
        this.parseLoopConstruct(lead);
        return false;
      }
      case 'for':
      case 'select': {
        this.parseForOrSelectConstruct(lead);
        return false;
      }
      case 'case': {
        this.parseCaseConstruct(lead);
        return false;
      }
      case '{': {
        this.parseDelimitedCompound(lead, '}');
        return false;
      }
      case '[[': {
        this.parseConditionalConstruct(lead);
        return true;
      }
      default: {
        this.failUnexpected(lead);
      }
    }
  }

  private tryParseArithmeticConstruct(): boolean {
    const open = this.peek();
    const closeEnd = arithmeticEnd(this.text, open.start);
    if (closeEnd !== undefined) {
      this.text.arithmeticRegions.push({
        opener: '((',
        openStart: open.start,
        start: open.start + 2,
        end: closeEnd - 2,
        closeEnd,
        keepsSemicolons: false,
      });
      this.seekTo(closeEnd);
      return true;
    }
    this.seekTo(open.start + 1);
    this.cached = { ...open, value: '(', end: open.start + 1 };
    return false;
  }

  private parseLoopConstruct(open: ShellToken): void {
    this.withBlock(open, () => {
      this.advance();
      this.parseCompoundList();
      this.requireKeyword('do');
      this.parseCompoundList();
      this.requireKeyword('done');
    });
  }

  private parseIfConstruct(open: ShellToken): void {
    this.withBlock(open, () => {
      this.advance();
      this.parseCompoundList();
      this.requireKeyword('then');
      this.parseCompoundList();
      while (this.hasKeyword(this.peek(), 'elif')) {
        this.advance();
        this.parseCompoundList();
        this.requireKeyword('then');
        this.parseCompoundList();
      }
      if (this.hasKeyword(this.peek(), 'else')) {
        this.advance();
        this.parseCompoundList();
      }
      this.requireKeyword('fi');
    });
  }

  private parseForOrSelectConstruct(open: ShellToken): void {
    this.withBlock(open, () => {
      this.advance();
      const target = this.peek();
      let allowsBraceBody = true;
      if (this.hasOperator(target, '((') && open.value === 'for') {
        this.parseCStyleForHeader(open, target);
      } else {
        allowsBraceBody = this.parseWordListForHeader(target);
      }
      this.parseLoopBodyGroup(allowsBraceBody);
    });
  }

  private parseWordListForHeader(variable: ShellToken): boolean {
    if (variable.kind !== 'word') this.failUnexpected(variable);
    if (!isIdentifier(variable.value)) this.maskWordToken(variable);
    this.advance();
    const hadNewline = this.consumeNewlines();
    const afterName = this.peek();
    if (afterName.kind === 'word' && afterName.value === 'in' && !afterName.quoted) {
      this.advance();
      while (this.peek().kind === 'word' || this.peek().kind === 'ioNumber') this.advance();
      const term = this.peek();
      if (!this.hasOperator(term, ';') && term.kind !== 'newline') this.failUnexpected(term);
    } else if (!this.hasOperator(afterName, ';')) {
      return hadNewline;
    }
    this.advance();
    this.consumeNewlines();
    return true;
  }

  private parseCStyleForHeader(forKeyword: ShellToken, openParens: ShellToken): void {
    const close = arithmeticClose(this.text, openParens.start);
    if (!close.doubleClosed) this.failSingleClosedForHeader(close.index);
    const closeEnd = close.index + 2;
    const sections = forHeaderSemicolons(this.text, openParens.start + 2, closeEnd - 2).length + 1;
    if (sections < 3) this.text.fail(forKeyword.row, 'syntax error: arithmetic expression required');
    if (sections > 3) this.text.fail(forKeyword.row, "syntax error: `;' unexpected");
    this.text.arithmeticRegions.push({
      opener: '((',
      openStart: openParens.start,
      start: openParens.start + 2,
      end: closeEnd - 2,
      closeEnd,
      keepsSemicolons: true,
    });
    this.seekTo(closeEnd);
    if (this.hasOperator(this.peek(), ';')) this.advance();
    this.consumeNewlines();
  }

  private failSingleClosedForHeader(singleCloseIndex: number): never {
    const { source } = this.text;
    const after = singleCloseIndex + 1;
    const next = source[after];
    let near: string;
    if (next === ';' || next === '&' || next === '|') {
      near = next;
    } else if (next !== undefined && !' \t\n\r'.includes(next)) {
      let end = after;
      while (end < source.length && !' \t\n;|&'.includes(source[end])) end++;
      near = trailingLineToken(source, end) ?? '(';
    } else {
      near = trailingLineToken(source, after) ?? '(';
    }
    this.text.fail(this.text.rowAt(singleCloseIndex), `syntax error near \`${near}'`);
  }

  private parseLoopBodyGroup(allowsBraceBody: boolean): void {
    const open = this.peek();
    if (allowsBraceBody && this.hasKeyword(open, '{')) {
      this.parseDelimitedCompound(open, '}');
      return;
    }
    this.requireKeyword('do');
    this.parseCompoundList();
    this.requireKeyword('done');
  }

  private parseCaseConstruct(open: ShellToken): void {
    this.withBlock(open, () => {
      this.advance();
      const subject = this.peek();
      if (subject.kind !== 'word' && subject.kind !== 'ioNumber') this.failUnexpected(subject);
      this.advance();
      this.consumeNewlines();
      const inKeyword = this.peek();
      if (inKeyword.kind !== 'word' || inKeyword.value !== 'in' || inKeyword.quoted) this.failUnexpected(inKeyword);
      this.advance();
      for (;;) {
        this.consumeNewlines();
        if (this.hasKeyword(this.peek(), 'esac')) {
          this.advance();
          return;
        }
        this.parseCaseBranch();
      }
    });
  }

  private parseCaseBranch(): void {
    if (this.hasOperator(this.peek(), '(')) this.advance();
    this.parseCasePattern();
    while (this.hasOperator(this.peek(), '|')) {
      this.advance();
      this.parseCasePattern();
    }
    if (!this.hasOperator(this.peek(), ')')) this.failUnexpected(this.peek());
    this.advance();
    this.consumeNewlines();
    if (!this.isCaseTerminator(this.peek()) && !this.hasKeyword(this.peek(), 'esac')) {
      this.parseCompoundList();
      const afterBody = this.peek();
      if (!this.isCaseTerminator(afterBody) && !this.hasKeyword(afterBody, 'esac')) this.failUnexpected(afterBody);
    }
    if (this.isCaseTerminator(this.peek())) this.advance();
  }

  private isCaseTerminator(token: ShellToken): boolean {
    return token.kind === 'operator' && CASE_CLAUSE_TERMINATORS.has(token.value);
  }

  private parseCasePattern(): void {
    const pat = this.peek();
    if (pat.kind !== 'word' && pat.kind !== 'ioNumber') this.failUnexpected(pat);
    this.advance();
  }

  private parseDelimitedCompound(open: ShellToken, closeSymbol: string): void {
    this.withBlock(open, () => {
      this.advance();
      this.parseCompoundList();
      const end = this.peek();
      const matched = closeSymbol === ')' ? this.hasOperator(end, ')') : this.hasKeyword(end, closeSymbol);
      if (!matched) this.failUnexpected(end);
      this.advance();
    });
  }

  private parseConditionalConstruct(open: ShellToken): void {
    this.withBlock(open, () => {
      const outcome = parseConditional(this.text, open.end);
      if ('error' in outcome) throw new SyntaxFailure(outcome.error.row, outcome.error.text, outcome.error.near);
      this.seekTo(outcome.end);
    });
  }

  private parseFunctionKeywordForm(): void {
    this.advance();
    const fnName = this.peek();
    if (fnName.kind !== 'word' || this.isKeywordToken(fnName)) this.failUnexpected(fnName);
    if (SHOPT_DISPATCHERS.has(fnName.value)) this.text.shoptShadowed = true;
    if (DECLARATION_NAMES.has(fnName.value) || !isIdentifier(fnName.value)) {
      this.maskWordToken(fnName);
    }
    this.advance();
    if (this.hasOperator(this.peek(), '(')) {
      this.advance();
      if (!this.hasOperator(this.peek(), ')')) this.failUnexpected(this.peek());
      this.advance();
    }
    this.parseFunctionBody();
  }

  private parseFunctionBody(): void {
    this.consumeNewlines();
    const bodyLead = this.peek();
    const validCompound =
      this.hasOperator(bodyLead, '(') ||
      this.hasOperator(bodyLead, '((') ||
      (bodyLead.kind === 'word' &&
        this.isKeywordToken(bodyLead) &&
        !CONTINUATION_OR_CLOSING_KEYWORDS.has(bodyLead.value) &&
        bodyLead.value !== '!');
    if (!validCompound || bodyLead.value === 'function' || bodyLead.value === 'time' || bodyLead.value === 'coproc') {
      this.failUnexpected(bodyLead);
    }
    // A function body runs in this shell only when the function is called, which only the run can tell.
    this.functionDepth++;
    try {
      this.conditionally(() => this.parseCompoundWithRedirections());
    } finally {
      this.functionDepth--;
    }
  }

  // code-gauge-allow functionCognitiveComplexity -- Parses simple commands (redirections, prefix assignments, arguments) and `name () body` functions.
  private parseSimpleOrFunctionDef(): void {
    let commandName: string | undefined;
    const words: string[] = [];
    for (let position = 0; ; position++) {
      const context: WordContext =
        commandName === undefined ? 'command' : DECLARATION_NAMES.has(commandName) ? 'declaration' : 'argument';
      const token = this.peek(context);
      if (this.consumeDescriptorVariable(token) || token.kind === 'ioNumber' || this.isRedirectionOperator(token)) {
        this.parseOneRedirection();
        continue;
      }
      if (token.kind !== 'word') {
        this.recordExtglobSetting(words);
        return;
      }
      this.advance();
      commandName ??= isAssignmentWord(token.value) ? undefined : token.value;
      if (commandName !== undefined) words.push(token.value);
      if (position === 0 && commandName !== undefined && this.hasOperator(this.peek(), '(')) {
        if (SHOPT_DISPATCHERS.has(token.value)) this.text.shoptShadowed = true;
        if (DECLARATION_NAMES.has(token.value) || !isIdentifier(token.value)) {
          this.maskWordToken(token);
        }
        this.advance();
        if (!this.hasOperator(this.peek(), ')')) this.failUnexpected(this.peek());
        this.advance();
        this.parseFunctionBody();
        return;
      }
    }
  }

  /** Bash reads each line after running the lines before it, so a `shopt` this shell runs changes later lines. */
  private recordExtglobSetting(words: readonly string[]): void {
    const setting = this.separateShellDepth === 0 ? extglobSetBy(words) : undefined;
    if (setting !== undefined) {
      // A function named `shopt`, `command`, or `builtin` may take the call instead of the builtin.
      const uncertain = setting.uncertain || this.conditionalDepth > 0 || this.text.shoptShadowed;
      this.lineExtglob.push({ on: setting.on, uncertain, inFunction: this.functionDepth > 0 });
    }
  }

  private maskWordToken(token: ShellToken): void {
    const { source } = this.text;
    for (let i = token.start; i < token.end; i++) {
      if (source[i] === '\n' || (source[i] === '\\' && source[i + 1] === '\n')) continue;
      this.text.declarationFunctionStarts.push(i);
    }
  }

  private parseTrailingRedirections(): void {
    for (;;) {
      const token = this.peek();
      if (!this.consumeDescriptorVariable(token) && token.kind !== 'ioNumber' && !this.isRedirectionOperator(token)) {
        return;
      }
      this.parseOneRedirection();
    }
  }

  /**
   * Reads `{name}` written right before a redirection operator, which names the descriptor the redirection allocates
   * wherever a redirection may stand, recording it for the grammar, which reads it only as a word.
   */
  private consumeDescriptorVariable(token: ShellToken): boolean {
    if (!isDescriptorVariableWord(token, this.text.source)) return false;
    this.text.descriptorVariables.push({ start: token.start, end: token.end, name: token.value.slice(1, -1) });
    this.advance();
    return true;
  }

  private parseOneRedirection(): void {
    if (this.peek().kind === 'ioNumber') this.advance();
    const op = this.peek();
    if (!this.isRedirectionOperator(op)) this.failUnexpected(op);
    this.advance();
    const target = this.peek();
    if (target.kind !== 'word' && target.kind !== 'ioNumber') this.failUnexpected(target);
    this.advance();
  }

  private peek(context: WordContext = 'argument'): ShellToken {
    if (
      this.cached &&
      this.cachedContext === 'argument' &&
      context !== 'argument' &&
      this.needsAssignmentRescan(this.cached)
    ) {
      const { start } = this.cached;
      while ((this.text.backquotes.at(-1)?.start ?? -1) >= start) this.text.backquotes.pop();
      while ((this.text.literalSingleQuotes.at(-1) ?? -1) >= start) this.text.literalSingleQuotes.pop();
      while ((this.text.declarationFunctionStarts.at(-1) ?? -1) >= start) this.text.declarationFunctionStarts.pop();
      while ((this.text.arithmeticRegions.at(-1)?.openStart ?? -1) >= start) this.text.arithmeticRegions.pop();
      this.stream.position = start;
      this.cached = undefined;
    }
    if (!this.cached) {
      this.cached = this.stream.readNext(context);
      this.cachedContext = context;
    }
    return this.cached;
  }

  private needsAssignmentRescan(token: ShellToken): boolean {
    if (token.kind !== 'word') return false;
    if (this.text.source[token.end] === '(' && isCompoundAssignmentPrefix(token.value)) return true;
    return token.value.includes('[');
  }

  private advance(): ShellToken {
    const token = this.cached ?? this.peek();
    this.cached = undefined;
    return token;
  }

  private seekTo(index: number): void {
    this.cached = undefined;
    this.stream.position = index;
  }

  private consumeNewlines(): boolean {
    let consumed = false;
    while (this.peek().kind === 'newline') {
      this.advance();
      consumed = true;
    }
    return consumed;
  }

  private withBlock(open: ShellToken, body: () => void): void {
    this.activeBlocks.push({ keyword: open.value, row: open.row });
    body();
    this.activeBlocks.pop();
  }

  private requireKeyword(expected: string): void {
    const next = this.peek();
    if (!this.hasKeyword(next, expected)) this.failUnexpected(next);
    this.advance();
  }

  private canBeginCommand(token: ShellToken): boolean {
    if (token.kind === 'ioNumber' || this.isRedirectionOperator(token)) return true;
    if (this.hasOperator(token, '(') || this.hasOperator(token, '((')) return true;
    return token.kind === 'word' && !(this.isKeywordToken(token) && CONTINUATION_OR_CLOSING_KEYWORDS.has(token.value));
  }

  private isKeywordToken(token: ShellToken): boolean {
    return !token.quoted && KEYWORDS.has(token.value);
  }

  private hasKeyword(token: ShellToken, expected: string): boolean {
    return token.kind === 'word' && token.value === expected && !token.quoted;
  }

  private hasOperator(token: ShellToken, expected: string): boolean {
    return token.kind === 'operator' && token.value === expected;
  }

  private isRedirectionOperator(token: ShellToken): boolean {
    return token.kind === 'operator' && REDIRECTION_OPERATORS.has(token.value);
  }

  private failUnexpected(token: ShellToken): never {
    if (token.kind === 'eof') this.failAtEof();
    const shown = token.kind === 'newline' ? 'newline' : token.value === '((' ? '(' : formatSyntaxToken(token.value);
    // The symbol closing the substitution, when it comes too early, takes no suffix: `)` and an unquoted word `}`.
    const closes =
      this.closer === ')'
        ? this.hasOperator(token, ')')
        : token.kind === 'word' && token.value === '}' && !token.quoted;
    const suffix = this.insideSubstitution && !closes ? ` while looking for matching \`${this.closer}'` : '';
    this.text.fail(token.row, `syntax error near unexpected token \`${shown}'${suffix}`);
  }

  private failAtEof(): never {
    const row = this.text.eofRow;
    if (this.insideSubstitution) this.text.fail(row, `unexpected EOF while looking for matching \`${this.closer}'`);
    const innermost = this.activeBlocks.at(-1);
    if (innermost) {
      this.text.fail(
        row,
        `syntax error: unexpected end of file from \`${innermost.keyword}' command on line ${innermost.row + 1}`
      );
    }
    this.text.fail(row, 'syntax error: unexpected end of file');
  }
}

/** Offsets of top-level `;` separators in `for ((init; condition; update))` outside quotes, expansions, and `(...)`. */
function forHeaderSemicolons(text: SourceText, start: number, end: number): number[] {
  const offsets: number[] = [];
  let parenDepth = 0;
  for (let i = start; i < end;) {
    const ch = text.source[i];
    if (ch === ';' && parenDepth === 0) offsets.push(i);
    else if (ch === '(') parenDepth++;
    else if (ch === ')') parenDepth--;
    i = ch === '(' || ch === ')' || ch === ';' ? i + 1 : skipWordPiece(text, i);
  }
  return offsets;
}
