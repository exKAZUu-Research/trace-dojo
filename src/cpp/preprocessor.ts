// code-gauge-allow-file fileNcss -- Directives and macro expansion share the macros and the current line.
import type { PPToken } from '../c/lexer';
import { evaluatePreprocessorCondition } from '../c/preprocessorCondition';
import { CompileError, type SourceDiagnostic } from '../interpreter/diagnostics';
import { ExecutionBudget, isHostStackOverflow } from '../interpreter/limits';
import { unsupported } from './errors';
import { isLibcHeaderMacro } from './library/libcGlobals';
import { ASSERT_FAILURE } from './library/registry';

interface Token {
  kind: 'identifier' | 'number' | 'string' | 'char' | 'punctuator' | 'other';
  text: string;
  space: boolean;
  /** The macros whose expansion made the token, which it must not expand again. */
  hide?: ReadonlySet<string>;
  /** The row the program wrote the token on, for the tokens of an invocation that spans lines. */
  row?: number;
}

interface Macro {
  /** The parameters of a function-like macro, or undefined for an object-like one. */
  params?: string[];
  body: Token[];
}

interface Conditional {
  row: number;
  active: boolean;
  taken: boolean;
  parentActive: boolean;
  sawElse: boolean;
}

/** The directives a program may use besides `#include`, whose presence makes the preprocessor run. */
const DIRECTIVE =
  /^[ \t]*#[ \t]*(?:define|undef|if|ifdef|ifndef|elif|elifdef|elifndef|else|endif|error|warning|line|pragma)\b/m;

const PUNCTUATORS = [
  '%:%:',
  '<=>',
  '->*',
  '...',
  '<<=',
  '>>=',
  '##',
  '::',
  '.*',
  '->',
  '++',
  '--',
  '<<',
  '>>',
  '<=',
  '>=',
  '==',
  '!=',
  '&&',
  '||',
  '*=',
  '/=',
  '%=',
  '+=',
  '-=',
  '&=',
  '^=',
  '|=',
  '<:',
  ':>',
  '<%',
  '%>',
  '%:',
];

const PREDEFINED_MACROS: Record<string, string> = { __cplusplus: '202002L' };

const DYNAMIC_MACROS = ['__LINE__', '__FILE__', '__DATE__', '__TIME__'];
const PREDEFINED = new RegExp(
  `\\b(?:${[...Object.keys(PREDEFINED_MACROS), ...DYNAMIC_MACROS, '_Pragma', 'assert'].join('|')})\\b`
);

/**
 * The reserved names of the shapes clang++ gives its predefined macros and operators (`__cpp_*`, `__has_*`, `__*__`),
 * whose values depend on the compiler and its target, so a test of one is rejected unless it is in
 * {@link OTHER_PLATFORM_MACROS} or the program defines it.
 */
const UNKNOWN_PREDEFINED = /^__(?:cpp_\w+|has_\w+|\w+__)$/;

/** The names identifying other platforms that portable programs test, which clang++ leaves undefined on arm64 macOS. */
const OTHER_PLATFORM_MACROS = new Set([
  '__linux__',
  '__gnu_linux__',
  '__unix__',
  '__ANDROID__',
  '__FreeBSD__',
  '__CYGWIN__',
  '__MINGW32__',
  '__MINGW64__',
  '__EMSCRIPTEN__',
  '__x86_64__',
  '__i386__',
]);

const FILE_NAME = 'main.cpp';

/** A line ending in a backslash and spaces, which compilers splice and the grammar does not. */
const SPACED_SPLICE = /\\[ \t]+\r?$/m;

/**
 * Runs the C++ preprocessor (C++20 [cpp]) on a program, keeping every line on its row: directives and the lines that
 * conditional inclusion leaves out become empty, and the lines that use macros take their expansion. A program
 * without directives besides `#include`, without `assert`, and without a line spliced after spaces stays as written. `#include` lines
 * stay for the compiler to read.
 */
export function preprocessCpp(source: string): string {
  if (!DIRECTIVE.test(source) && !PREDEFINED.test(source) && !SPACED_SPLICE.test(source)) return source;
  const preprocessor = new Preprocessor();
  try {
    return preprocessor.run(source);
  } catch (error) {
    // How deep macros and #if conditions may nest depends on the host's stack, as it does for compilation.
    if (isHostStackOverflow(error))
      unsupported(preprocessor.row, 'マクロや #if の条件を、ここまで深く入れ子にすること');
    throw error;
  }
}

class Preprocessor {
  private readonly macros = new Map<string, Macro>();
  private readonly headers = new Set<string>();
  private readonly budget = new ExecutionBudget();
  private readonly errors: SourceDiagnostic[] = [];
  private lineOffset = 0;
  /** The string literal `__FILE__` expands to, which `#line` may change. */
  private fileName = `"${FILE_NAME}"`;
  row = 0;
  /** The row of the last line expanded together with the one on `row`, whose number `__LINE__` in a macro's body gives. */
  private lastRow = 0;
  private programMacros = new Set<string>();

  constructor() {
    for (const [name, value] of Object.entries(PREDEFINED_MACROS)) this.macros.set(name, { body: tokenize(value) });
  }

  // code-gauge-allow functionCognitiveComplexity -- One loop dispatches each line on the state that the lines before it left.
  // code-gauge-allow functionNcss -- One loop dispatches each line on the state that the lines before it left.
  run(source: string): string {
    this.programMacros = new Set(
      Array.from(source.matchAll(/^[ \t]*#[ \t]*define[ \t]+([A-Za-z_]\w*)/gm), ([, name]) => name)
    );
    const lines = logicalLines(source);
    const output: string[] = [];
    const conditionals: Conditional[] = [];
    const isActive = (): boolean => conditionals.every((conditional) => conditional.active);
    // The row of a block comment a line left out of the output opened and that has not closed yet.
    let openedOnLeftOut: number | undefined;
    const leaveOut = (line: LogicalLine): void => {
      if (line.endsInComment && !line.startsInComment) openedOnLeftOut = line.row;
      else if (!line.endsInComment) openedOnLeftOut = undefined;
    };
    for (let index = 0; index < lines.length; index++) {
      const line = lines[index];
      this.row = line.row;
      this.lastRow = line.row;
      this.budget.spend(Math.ceil((line.text.length + 1) / 64));
      const continuationRows = '\n'.repeat(line.rows - 1);
      const directive = /^[ \t]*#[ \t]*([A-Za-z_]*)(.*)$/s.exec(line.code);
      try {
        if (directive && !line.startsInComment && line.rawContinuation === undefined) {
          const [, name, rest] = directive;
          const kept = this.directive(name, rest.trim(), conditionals, isActive()) && isActive();
          if (!kept) leaveOut(line);
          output.push(kept ? line.text + continuationRows : continuationRows);
          continue;
        }
        if (!isActive()) {
          leaveOut(line);
          output.push(continuationRows);
          continue;
        }
        if (line.startsInComment) {
          const opened = openedOnLeftOut;
          openedOnLeftOut = undefined;
          this.rejectCommentLeftOpen(opened);
        }
        const { text, count } = this.expandLines(lines, index);
        index += count - 1;
        output.push(text);
      } catch (error) {
        if (!(error instanceof CompileError)) throw error;
        this.errors.push(...error.diagnostics);
        output.push(continuationRows);
      }
    }
    const unterminated = conditionals.at(-1);
    if (unterminated) this.errors.push({ row: unterminated.row, message: '#if に対応する #endif がありません。' });
    if (this.errors.length > 0) throw new CompileError(this.errors.slice(0, 5));
    return output.join('\n');
  }

  private rejectCommentLeftOpen(openedRow: number | undefined): void {
    if (openedRow !== undefined)
      unsupported(openedRow, 'プリプロセッサの指令の行や #if で除外される行から、残る行へ続く /* */ コメント');
  }

  /** Handles a directive, telling whether its line stays for the compiler (an `#include`). */
  private directive(name: string, rest: string, conditionals: Conditional[], active: boolean): boolean {
    const top = conditionals.at(-1);
    switch (name) {
      case 'if':
      case 'ifdef':
      case 'ifndef': {
        let value = false;
        try {
          value = active && this.condition(name, rest);
        } finally {
          // A condition in error still opens its group, so that its #else and #endif match.
          conditionals.push({ row: this.row, active: value, taken: value, parentActive: active, sawElse: false });
        }
        return false;
      }
      case 'elif':
      case 'elifdef':
      case 'elifndef': {
        if (!top || top.sawElse) return this.fail(`#${name} に対応する #if がありません。`);
        let value = false;
        try {
          value = top.parentActive && !top.taken && this.condition(name.replace('el', ''), rest);
        } finally {
          top.active = value;
          top.taken ||= value;
        }
        return false;
      }
      case 'else': {
        if (!top || top.sawElse) return this.fail('#else に対応する #if がありません。');
        top.active = top.parentActive && !top.taken;
        top.taken = true;
        top.sawElse = true;
        return false;
      }
      case 'endif': {
        if (!top) return this.fail('#endif に対応する #if がありません。');
        conditionals.pop();
        return false;
      }
      default: {
        break;
      }
    }
    if (!active) return false;
    switch (name) {
      case 'include': {
        const header = /^<([^>]+)>/.exec(rest)?.[1]?.trim();
        if (header) this.headers.add(header);
        // Like the SDK's <assert.h>, each inclusion defines assert by whether NDEBUG is defined at that point.
        if (header === 'cassert' || header === 'assert.h')
          this.define(
            this.macros.has('NDEBUG')
              ? 'assert(e) ((void)0)'
              : `assert(e) ((e) ? (void)0 : ${ASSERT_FAILURE}(__func__, __FILE__, __LINE__, #e))`
          );
        return true;
      }
      case 'define': {
        this.define(rest);
        return false;
      }
      case 'undef': {
        this.macros.delete(rest.split(/\s/)[0]);
        return false;
      }
      case 'error': {
        return this.fail(`#error ${rest}`);
      }
      case 'pragma': {
        if (isPackPragma(rest)) return unsupported(this.row, '#pragma pack');
        return false;
      }
      case 'warning':
      case '': {
        return false;
      }
      case 'line': {
        const written = /^(\d+)(?:\s+("(?:[^"\\\n]|\\.)*"))?/.exec(rest);
        const line = Number(written?.[1]);
        if (!Number.isFinite(line)) return this.fail('#line には行番号を書いてください。');
        this.lineOffset = line - (this.row + 2);
        if (written?.[2]) this.fileName = written[2];
        return false;
      }
      default: {
        return this.fail(`プリプロセッサの指令 #${name} はありません。`);
      }
    }
  }

  private fail(message: string): never {
    throw new CompileError([{ row: this.row, message }]);
  }

  private define(rest: string): void {
    const match = /^([A-Za-z_]\w*)(\()?/.exec(rest);
    if (!match) return this.fail('#define の後にマクロの名前を書いてください。');
    const name = match[1];
    if (name === 'defined') return this.fail('defined はマクロの名前にできません。');
    if (!match[2]) {
      this.macros.set(name, { body: this.macroBody(rest.slice(name.length)) });
      return;
    }
    const close = rest.indexOf(')');
    if (close === -1) return this.fail(`マクロ ${name} の引数の並びに ) がありません。`);
    const params = rest
      .slice(name.length + 1, close)
      .split(',')
      .map((param) => param.trim())
      .filter((param) => param !== '');
    if (params.at(-1) === '...') return unsupported(this.row, '可変個の引数をとるマクロ');
    this.macros.set(name, { params, body: this.macroBody(rest.slice(close + 1)) });
  }

  private macroBody(text: string): Token[] {
    const body = tokenize(text);
    if (body.some((token) => token.text === '##')) return unsupported(this.row, 'マクロの ## による字句の連結');
    return body;
  }

  private condition(kind: string, rest: string): boolean {
    if (kind === 'ifdef' || kind === 'ifndef') {
      const name = rest.split(/\s/)[0];
      if (!name) return this.fail(`#${kind} の後にマクロの名前を書いてください。`);
      return this.isDefined(name) === (kind === 'ifdef');
    }
    const tokens = this.resolveDefined(tokenize(rest));
    const expanded = this.expand(tokens).map((token): Token => {
      if (token.kind !== 'identifier') return token;
      // The compiler, not the preprocessor, knows the values of the macros the headers define.
      if (isLibcHeaderMacro(token.text, this.headers) || this.isUnknownPredefined(token.text))
        return unsupported(this.row, `#${kind} の条件での ${token.text} の値`);
      // The names left after expansion are 0, but for C++'s `true` (C++20 [cpp.cond]p12).
      return { ...token, kind: 'number', text: token.text === 'true' ? '1' : '0' };
    });
    const pp = expanded.map((token): PPToken => ({
      kind: token.kind,
      text: token.kind === 'number' ? token.text.replaceAll("'", '') : token.text,
      row: this.row,
      space: token.space,
    }));
    return evaluatePreprocessorCondition(pp, this.row) !== 0n;
  }

  private isDefined(name: string): boolean {
    if (this.macros.has(name) || isDynamic(name) || isLibcHeaderMacro(name, this.headers)) return true;
    if (this.isUnknownPredefined(name)) return unsupported(this.row, `${name} が定義されているかの判定`);
    return false;
  }

  private isUnknownPredefined(name: string): boolean {
    return UNKNOWN_PREDEFINED.test(name) && !OTHER_PLATFORM_MACROS.has(name) && !this.programMacros.has(name);
  }

  /** Replaces `defined X` and `defined(X)` with 1 or 0, before macros expand. */
  private resolveDefined(tokens: Token[]): Token[] {
    const result: Token[] = [];
    for (let index = 0; index < tokens.length; index++) {
      const token = tokens[index];
      if (token.text === '__has_include') return unsupported(this.row, '__has_include');
      if (token.text === 'defined') {
        const parenthesized = tokens[index + 1]?.text === '(';
        const name = tokens[index + (parenthesized ? 2 : 1)];
        if (name?.kind !== 'identifier') return this.fail('defined の後にマクロの名前を書いてください。');
        result.push({ kind: 'number', text: this.isDefined(name.text) ? '1' : '0', space: token.space });
        index += parenthesized ? 3 : 1;
        continue;
      }
      result.push(token);
    }
    return result;
  }

  /**
   * The expansion of a line, with the lines after it that the arguments of an invocation it starts go on to, filling
   * the rows of the `count` lines it takes.
   */
  private expandLines(lines: readonly LogicalLine[], index: number): { text: string; count: number } {
    const line = lines[index];
    const rawText = line.code.slice(0, line.rawContinuation ?? 0);
    const tokens = tokenize(line.code.slice(rawText.length));
    const expands = (name: string): boolean => this.macros.has(name) || isDynamic(name) || name === '_Pragma';
    if (!tokens.some((token) => token.kind === 'identifier' && expands(token.text)))
      return { text: line.text + '\n'.repeat(line.rows - 1), count: 1 };
    let count = 1;
    let expansion = this.expandInvocations(tokens, lines[index + 1]);
    while (typeof expansion === 'string') {
      const macro = expansion;
      for (const token of tokens) token.row ??= line.row;
      do {
        tokens.push(...this.continuationTokens(macro, lines[index + count]));
        count++;
      } while (parenthesisDepth(tokens) > 0);
      expansion = this.expandInvocations(tokens, lines[index + count]);
    }
    const last = lines[index + count - 1];
    const expanded = spell(this.removePragmaOperators(expansion), line.row);
    const start = line.startsInComment ? '*/ ' : `${rawText}${rawText && tokens[0]?.space ? ' ' : ''}`;
    const remainingRows = last.row + last.rows - 1 - line.row - (expanded.match(/\n/g)?.length ?? 0);
    return { text: `${start}${expanded}${last.endsInComment ? ' /*' : ''}${'\n'.repeat(remainingRows)}`, count };
  }

  /** The tokens of a line that the invocation of a macro goes on to. */
  private continuationTokens(macro: string, line: LogicalLine | undefined): Token[] {
    if (!line) throw new UnclosedInvocation(this.row, macro);
    if (line.rawContinuation !== undefined || (!line.startsInComment && /^\s*#/.test(line.code)))
      return unsupported(this.row, `文字列や # で始まる行をはさんだマクロ ${macro} の呼び出し`);
    this.budget.spend(Math.ceil((line.text.length + 1) / 64));
    this.lastRow = line.row;
    return tokenize(line.code).map((token, index) => ({ ...token, space: index === 0 || token.space, row: line.row }));
  }

  /** The expansion of tokens, or the name of the macro whose invocation goes on to the next line. */
  private expandInvocations(tokens: Token[], next: LogicalLine | undefined): Token[] | string {
    try {
      const expansion = this.expand(tokens);
      const last = expansion.at(-1);
      const continues =
        last &&
        this.isUnexpandedFunctionLike(last) &&
        next?.rawContinuation === undefined &&
        /^\s*\(/.test(next?.code ?? '');
      return continues ? last.text : expansion;
    } catch (error) {
      if (!(error instanceof UnclosedInvocation)) throw error;
      // Parentheses that macros' bodies leave open are not closed by reading more lines.
      if (parenthesisDepth(tokens) <= 0)
        return unsupported(this.row, `かっこの対応がとれていないマクロ ${error.macro} の呼び出し`);
      return error.macro;
    }
  }

  /** Removes `_Pragma("...")`, which asks only for what the interpreter does anyway, as #pragma does. */
  private removePragmaOperators(tokens: Token[]): Token[] {
    const result: Token[] = [];
    for (let index = 0; index < tokens.length; index++) {
      if (tokens[index].text === '_Pragma' && tokens[index + 1]?.text === '(') {
        if (isPackPragma(tokens[index + 2]?.text.replaceAll(/^L?"|"$/g, '') ?? ''))
          unsupported(this.row, '#pragma pack');
        index += 3;
        continue;
      }
      result.push(tokens[index]);
    }
    return result;
  }

  private expand(tokens: Token[]): Token[] {
    const result: Token[] = [];
    for (let index = 0; index < tokens.length; index++) {
      this.budget.spend();
      const token = tokens[index];
      if (token.kind !== 'identifier' || token.hide?.has(token.text)) {
        result.push(token);
        continue;
      }
      if (isDynamic(token.text)) {
        result.push(this.dynamic(token));
        continue;
      }
      const macro = this.macros.get(token.text);
      if (!macro) {
        result.push(token);
        continue;
      }
      const hide = new Set([...(token.hide ?? []), token.text]);
      if (!macro.params) {
        const body = macro.body.map((part, at) => ({ ...part, space: at === 0 ? token.space : part.space, hide }));
        for (const part of this.rescanned(this.expand(body), tokens[index + 1], token.text)) result.push(part);
        continue;
      }
      if (tokens[index + 1]?.text !== '(') {
        result.push(token);
        continue;
      }
      const { args, end } = this.collectArguments(tokens, index + 1, token.text);
      index = end;
      const replaced = this.substitute(macro, args, token.text).map((part, at) => ({
        ...part,
        space: at === 0 ? token.space : part.space,
        hide: new Set([...(part.hide ?? []), ...hide]),
      }));
      for (const part of this.rescanned(this.expand(replaced), tokens[index + 1], token.text)) result.push(part);
    }
    return result;
  }

  /**
   * Rejects an expansion that ends in a function-like macro's name followed by `(`, whose invocation would take its
   * arguments from the tokens after the expanded macro, as rescanning does (C++20 [cpp.rescan]).
   */
  private rescanned(expansion: Token[], next: Token | undefined, name: string): Token[] {
    const last = expansion.at(-1);
    if (next?.text === '(' && last && this.isUnexpandedFunctionLike(last))
      return unsupported(
        this.row,
        `マクロ ${name} を展開してできた ${last.text} と、その後の ( によるマクロの呼び出し`
      );
    return expansion;
  }

  private isUnexpandedFunctionLike(token: Token): boolean {
    return token.kind === 'identifier' && !token.hide?.has(token.text) && !!this.macros.get(token.text)?.params;
  }

  private dynamic(token: Token): Token {
    if (token.text === '__LINE__')
      return {
        row: token.row,
        kind: 'number',
        text: String((token.row ?? this.lastRow) + 1 + this.lineOffset),
        space: token.space,
      };
    if (token.text === '__FILE__') return { kind: 'string', text: this.fileName, space: token.space };
    return unsupported(this.row, `${token.text}（翻訳した日時）`);
  }

  // code-gauge-allow functionCognitiveComplexity -- One flat scan tracks the depth of parentheses.
  private collectArguments(tokens: Token[], open: number, name: string): { args: Token[][]; end: number } {
    const args: Token[][] = [[]];
    let depth = 0;
    for (let index = open + 1; index < tokens.length; index++) {
      const token = tokens[index];
      if (token.text === '(') depth++;
      if (token.text === ')') {
        if (depth === 0) return { args: args.length === 1 && args[0].length === 0 ? [] : args, end: index };
        depth--;
      }
      if (token.text === ',' && depth === 0) {
        args.push([]);
        continue;
      }
      (args.at(-1) as Token[]).push(token);
    }
    throw new UnclosedInvocation(this.row, name);
  }

  private substitute(macro: Macro, written: Token[][], name: string): Token[] {
    const params = macro.params as string[];
    const args = params.length === 1 && written.length === 0 ? [[]] : written;
    if (args.length !== params.length) return this.fail(`マクロ ${name} の引数の数が合いません。`);
    const argumentOf = (token: Token): Token[] | undefined => {
      const index = token.kind === 'identifier' ? params.indexOf(token.text) : -1;
      return index < 0 ? undefined : (args[index] ?? []);
    };
    const body = macro.body;
    const result: Token[] = [];
    for (let index = 0; index < body.length; index++) {
      const token = body[index];
      if (token.text === '#' && body[index + 1] && argumentOf(body[index + 1])) {
        const arg = argumentOf(body[index + 1]) as Token[];
        result.push({ kind: 'string', text: stringize(arg), space: token.space });
        index++;
        continue;
      }
      const arg = argumentOf(token);
      if (arg) {
        for (const [at, part] of this.expand(arg).entries())
          result.push({ ...part, space: at === 0 ? token.space : part.space });
        continue;
      }
      result.push(token);
    }
    return result;
  }
}

/** An invocation whose arguments go on past the tokens at hand. */
class UnclosedInvocation extends CompileError {
  constructor(
    row: number,
    readonly macro: string
  ) {
    super([{ row, message: `マクロ ${macro} の呼び出しに ) がありません。` }]);
  }
}

function parenthesisDepth(tokens: readonly Token[]): number {
  let depth = 0;
  for (const { text } of tokens) {
    if (text === '(') depth++;
    if (text === ')') depth--;
  }
  return depth;
}

function isDynamic(name: string): boolean {
  return DYNAMIC_MACROS.includes(name);
}

function stringize(tokens: Token[]): string {
  const text = tokens
    .map((token, index) => {
      const spelled =
        token.kind === 'string' || token.kind === 'char'
          ? token.text.replaceAll(/[\\"]/g, String.raw`\$&`)
          : token.text;
      return index > 0 && token.space ? ` ${spelled}` : spelled;
    })
    .join('');
  return `"${text}"`;
}

/**
 * The text of tokens, with a space between two that would otherwise lex as other tokens or open a comment, and the
 * tokens written on the rows after `row` on their rows.
 */
function spell(tokens: Token[], row: number): string {
  let currentRow = row;
  return tokens
    .map((token, index) => {
      if (token.row !== undefined && token.row > currentRow) {
        const newlines = '\n'.repeat(token.row - currentRow);
        currentRow = token.row;
        return newlines + token.text;
      }
      const previous = tokens[index - 1];
      if (!previous) return token.text;
      return token.space || wouldMerge(previous.text, token.text) ? ` ${token.text}` : token.text;
    })
    .join('');
}

function wouldMerge(left: string, right: string): boolean {
  if (left.endsWith('/') && /^[*/]/.test(right)) return true;
  return tokenize(left + right)[0]?.text !== left;
}

interface LogicalLine {
  row: number;
  rows: number;
  text: string;
  code: string;
  startsInComment: boolean;
  /** Whether a block comment the line starts goes on past it, which an expansion must keep open. */
  endsInComment: boolean;
  /** The length of the code's start that continues a raw string literal of an earlier line, which stays as written. */
  rawContinuation?: number;
}

interface LineState {
  inComment: boolean;
  rawDelimiter?: string;
}

/** A backslash that ends a line, which compilers splice even when spaces follow it (with a warning). */
const LINE_SPLICE = /\\[ \t]*$/;

function logicalLines(source: string): LogicalLine[] {
  const physical = source.split(/\r?\n/);
  const lines: LogicalLine[] = [];
  let state: LineState = { inComment: false };
  for (let row = 0; row < physical.length;) {
    const startsInComment = state.inComment;
    let text = physical[row];
    let rows = 1;
    for (
      let splice = LINE_SPLICE.exec(text);
      splice && row + rows < physical.length && !endsInRawString(text, state);
      splice = LINE_SPLICE.exec(text)
    ) {
      text = `${text.slice(0, splice.index)}${physical[row + rows]}`;
      rows++;
    }
    const stripped = stripComments(text, state);
    state = stripped.state;
    // A line continued with backslashes keeps its rows: its text goes on the first, and the others stay empty.
    lines.push({
      row,
      rows,
      text,
      code: stripped.code,
      startsInComment,
      endsInComment: state.inComment,
      rawContinuation: stripped.rawContinuation,
    });
    row += rows;
  }
  return lines;
}

/** Whether a line ends inside a raw string literal, whose backslash before a newline is the literal's content. */
function endsInRawString(text: string, start: LineState): boolean {
  return stripComments(text, start).state.rawDelimiter !== undefined;
}

function stripComments(text: string, start: LineState): { code: string; state: LineState; rawContinuation?: number } {
  let code = '';
  let index = 0;
  let inComment = start.inComment;
  let rawContinuation: number | undefined;
  if (start.rawDelimiter !== undefined) {
    const close = text.indexOf(`)${start.rawDelimiter}"`);
    if (close === -1) return { code: text, state: start, rawContinuation: text.length };
    index = close + start.rawDelimiter.length + 2;
    code = text.slice(0, index);
    rawContinuation = index;
  }
  for (; index < text.length; index++) {
    if (inComment) {
      if (text.startsWith('*/', index)) {
        inComment = false;
        index++;
        code += ' ';
      }
      continue;
    }
    const char = text[index];
    const raw = char === '"' ? rawStringStart(text, index) : undefined;
    if (raw) {
      const close = text.indexOf(`)${raw.delimiter}"`, raw.contentStart);
      if (close === -1)
        return { code: code + text.slice(index), state: { inComment, rawDelimiter: raw.delimiter }, rawContinuation };
      const end = close + raw.delimiter.length + 2;
      code += text.slice(index, end);
      index = end - 1;
      continue;
    }
    // A number's digit separators (`10'000`) open no character literal.
    const number = /\d/.test(char) && !/\w/.test(text[index - 1] ?? '') ? PP_NUMBER.exec(text.slice(index)) : undefined;
    if (number) {
      code += number[0];
      index += number[0].length - 1;
      continue;
    }
    if (char === '"' || char === "'") {
      const end = literalEnd(text, index);
      code += text.slice(index, end);
      index = end - 1;
      continue;
    }
    if (text.startsWith('//', index)) break;
    if (text.startsWith('/*', index)) {
      inComment = true;
      index++;
      continue;
    }
    code += char;
  }
  return { code, state: { inComment }, rawContinuation };
}

const PP_NUMBER = /^\d(?:[eEpP][+-]|'?[\w.])*/;

function rawStringStart(text: string, quote: number): { delimiter: string; contentStart: number } | undefined {
  // The longest prefix, `u8R`, and the character before it fit in four characters.
  if (!/(?<![\w$])(?:u8|[uUL])?R$/.test(text.slice(Math.max(0, quote - 4), quote))) return undefined;
  const open = /^"([^()\\\s]{0,16})\(/.exec(text.slice(quote));
  return open ? { delimiter: open[1], contentStart: quote + open[0].length } : undefined;
}

function literalEnd(text: string, start: number): number {
  const quote = text[start];
  for (let index = start + 1; index < text.length; index++) {
    if (text[index] === '\\') index++;
    else if (text[index] === quote) return index + 1;
  }
  return text.length;
}

function tokenize(code: string): Token[] {
  const tokens: Token[] = [];
  let space = false;
  for (let index = 0; index < code.length;) {
    const char = code[index];
    if (/\s/.test(char)) {
      space = true;
      index++;
      continue;
    }
    const raw = /^(?:u8|[uUL])?R"([^(\s]*)\(/.exec(code.slice(index));
    if (raw) {
      const close = code.indexOf(`)${raw[1]}"`, index + raw[0].length);
      const end = close === -1 ? code.length : close + raw[1].length + 2;
      tokens.push({ kind: 'string', text: code.slice(index, end), space });
      index = end;
      space = false;
      continue;
    }
    const prefix = /^(?:u8|[uUL])?(["'])/.exec(code.slice(index));
    if (prefix) {
      const start = index + prefix[0].length - 1;
      let end = literalEnd(code, start);
      const suffix = /^[A-Za-z_]\w*/.exec(code.slice(end));
      if (suffix) end += suffix[0].length;
      tokens.push({ kind: prefix[1] === '"' ? 'string' : 'char', text: code.slice(index, end), space });
      index = end;
      space = false;
      continue;
    }
    const number = /^\.?\d(?:[eEpP][+-]|['\w.])*/.exec(code.slice(index));
    if (number) {
      tokens.push({ kind: 'number', text: number[0], space });
      index += number[0].length;
      space = false;
      continue;
    }
    const identifier = /^[A-Za-z_$\u0080-￿][\w$\u0080-￿]*/.exec(code.slice(index));
    if (identifier) {
      tokens.push({ kind: 'identifier', text: identifier[0], space });
      index += identifier[0].length;
      space = false;
      continue;
    }
    const punctuator = PUNCTUATORS.find((candidate) => code.startsWith(candidate, index)) ?? char;
    tokens.push({ kind: punctuator.length > 0 ? 'punctuator' : 'other', text: punctuator, space });
    index += punctuator.length;
    space = false;
  }
  return tokens;
}

/** Packing changes the layout that sizeof and offsetof report; other pragmas leave the output unchanged. */
function isPackPragma(text: string): boolean {
  return /^\s*pack\b/.test(text);
}
