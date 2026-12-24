import { CompileError, type SourceDiagnostic } from '../interpreter/diagnostics';
import { unsupported } from './convertBase';

/**
 * The symbols `dotnet run` defines for a file-based app: the Debug configuration's `DEBUG` and `TRACE`, and the target
 * framework's symbols for .NET 10.
 */
const PREDEFINED_SYMBOLS = [
  'DEBUG',
  'TRACE',
  'NET',
  'NET10_0',
  'NETCOREAPP',
  ...['5_0', '6_0', '7_0', '8_0', '9_0', '10_0'].map((version) => `NET${version}_OR_GREATER`),
  ...['1_0', '1_1', '2_0', '2_1', '2_2', '3_0', '3_1'].map((version) => `NETCOREAPP${version}_OR_GREATER`),
];

/** The compiler options that a program's `#:property` directives set. */
export interface BuildOptions {
  allowUnsafe: boolean;
  /** `CheckForOverflowUnderflow`, which makes integer arithmetic checked by default. */
  checkOverflow: boolean;
  implicitUsings: boolean;
  /** `InvariantGlobalization`, which makes the invariant culture the only one and the current one. */
  invariantGlobalization: boolean;
}

export interface PreprocessedSource {
  /** The source with directives and the lines they leave out blanked, so that rows and columns stay as written. */
  text: string;
  options: BuildOptions;
  lineMap: LineMap;
  /** The directives' errors, which Roslyn reports with the syntax errors, in the order of their rows. */
  diagnostics: SourceDiagnostic[];
}

/**
 * The rows that `#line` directives give the lines after them, which Roslyn reports diagnostics and `[CallerLineNumber]`
 * at; the trace keeps showing the rows as written, the program the learner sees.
 */
export class LineMap {
  /** The mappings in source order, each from its first row on: the row it maps that one to. */
  private readonly entries: { start: number; mapped: number }[] = [];

  map(row: number): number {
    const entry = this.entries.findLast(({ start }) => start <= row);
    return entry ? entry.mapped + row - entry.start : row;
  }

  /** Maps the rows from `start` on so that `start` becomes `mapped`. */
  add(start: number, mapped: number): void {
    this.entries.push({ start, mapped });
  }

  /** The error with its diagnostics at the rows Roslyn reports them. */
  remap(error: CompileError): CompileError {
    if (this.entries.length === 0) return error;
    return new CompileError(error.diagnostics.map(({ row, message }) => ({ row: this.map(row), message })));
  }
}

/** The `#:property` names that change nothing a program can observe, whatever their values. */
const IGNORED_PROPERTIES = new Set([
  'Nullable',
  'WarningLevel',
  'NoWarn',
  'Optimize',
  'OutputType',
  'RootNamespace',
  'AssemblyName',
  'PublishAot',
  'Deterministic',
  'DebugType',
  'DebugSymbols',
  'GenerateDocumentationFile',
  'ServerGarbageCollection',
  'ConcurrentGarbageCollection',
  'TieredCompilation',
  'TieredPGO',
  'Version',
  'UserSecretsId',
  'PredefinedCulturesOnly',
  'Platforms',
  'SatelliteResourceLanguages',
  'AutoreleasePoolSupport',
  'EventSourceSupport',
]);
/**
 * The `#:property` settings that change nothing only with one value: the target framework that the run reproduces, and
 * warnings left as warnings, since the run reports no warnings that could become errors, and preview features left off.
 */
const IGNORED_SETTINGS: Record<string, string> = {
  TargetFramework: 'net10.0',
  TreatWarningsAsErrors: 'false',
  EnablePreviewFeatures: 'false',
};
const LANGUAGE_VERSIONS = new Set(['latest', 'latestmajor', 'default', '14', '14.0']);

interface Conditional {
  kind: 'if';
  /** Whether a branch has already been taken, so that later `#elif` and `#else` branches are skipped. */
  taken: boolean;
  /** Whether the enclosing region is active. */
  parentActive: boolean;
  hasElse: boolean;
  /** Whether the current branch is active, once an `#elif` or `#else` has chosen it. */
  active?: boolean;
}

/**
 * An open `#if` or `#region`. Roslyn keeps both in one stack and checks only the innermost against each directive
 * that ends one, so an `#endif` inside a `#region` is reported and leaves both open.
 */
type OpenBlock = Conditional | { kind: 'region' };

const UNEXPECTED_ERRORS = {
  if: ['CS1027', '#endif ディレクティブ が必要です'],
  region: ['CS1038', '#endregion ディレクティブが必要です'],
  none: ['CS1028', '不適切なプリプロセッサ ディレクティブです'],
} as const;

/**
 * Runs C#'s preprocessing directives (C# spec §6.5) before the program is parsed: it evaluates `#if`, `#elif`,
 * `#else`, and `#endif` with the symbols `#define` and `#undef` set, and blanks the directives and the skipped lines.
 * Roslyn processes directives while it reads tokens, so a `#` starts a directive only at the start of a line outside
 * comments and strings; the scanner below follows those to know where lines start.
 */
export function preprocess(source: string): PreprocessedSource {
  return new Preprocessor(source).run();
}

/** The directives C# knows, of which those that an inactive region skips still need a known name there. */
const KNOWN_DIRECTIVES = new Set([
  'if',
  'elif',
  'else',
  'endif',
  'define',
  'undef',
  'region',
  'endregion',
  'error',
  'warning',
  'line',
  'pragma',
  'nullable',
]);

/** The state of one run of `preprocess`: the symbols, the open `#if`s and `#region`s, and the errors so far. */
class Preprocessor {
  private readonly lines: string[];
  private readonly symbols = new Set(PREDEFINED_SYMBOLS);
  private readonly options: BuildOptions = {
    allowUnsafe: false,
    checkOverflow: false,
    implicitUsings: true,
    invariantGlobalization: false,
  };
  private readonly diagnostics: SourceDiagnostic[] = [];
  private readonly blocks: OpenBlock[] = [];
  private readonly scanner = new LineScanner();
  private readonly lineMap = new LineMap();
  /** Whether a token came before, after which `#define`, `#undef`, and `#:` may not come. */
  private tokenSeen = false;

  constructor(source: string) {
    this.lines = source.split('\n');
  }

  run(): PreprocessedSource {
    const { lines, diagnostics } = this;
    for (let row = 0; row < lines.length; row++) {
      const line = lines[row];
      const directive = this.scanner.isInCode ? /^(\s*)#(.*)$/s.exec(line.replace(/\r$/, '')) : undefined;
      if (directive) {
        lines[row] = '';
        this.directive(directive[2], row, directive[1].length === 0);
      } else if (this.isActive()) {
        if (this.scanner.scan(line)) this.tokenSeen = true;
      } else lines[row] = '';
    }
    const innermost = this.blocks.at(-1);
    if (innermost) this.unexpected(lines.length - 1);
    return { text: lines.join('\n'), options: this.options, lineMap: this.lineMap, diagnostics };
  }

  private isActive(): boolean {
    const conditional = this.blocks.findLast((block) => block.kind === 'if');
    return !conditional || isBranchActive(conditional);
  }

  /** Reports a directive that the innermost open block does not let end it, by what that block is. */
  private unexpected(row: number): void {
    const [code, message] = UNEXPECTED_ERRORS[this.blocks.at(-1)?.kind ?? 'none'];
    this.error(row, code, message);
  }

  private error(row: number, code: string, message: string): void {
    this.diagnostics.push({ row, message: `${code}: ${message}` });
  }

  /** Runs one directive, the text after its `#`; a `#!` on the first line, at its start, is a shebang. */
  // code-gauge-allow functionNcss -- One case per kind of syntax or value that the function handles.
  private directive(body: string, row: number, startsLine: boolean): void {
    if (row === 0 && startsLine && body.startsWith('!')) return;
    const name = /^\s*([a-z]*)/.exec(body)?.[1] ?? '';
    const rest = body.slice(/^\s*[a-z]*\s*/.exec(body)?.[0].length ?? 0);
    if (body.startsWith(':')) {
      if (this.tokenSeen)
        this.error(row, 'CS9297', "ファイル内の最初のトークンの後に '#:' ディレクティブを指定することはできません");
      else if (this.isActive()) applyFileDirective(body.slice(1), row, this.options, this.symbols);
      return;
    }
    // `#define` and `#undef` report their syntax errors in an inactive region too, where only their effect is skipped.
    // An unknown name is an error in an inactive region too, as Roslyn reads the name of every directive (CS1024).
    const parsedWhenInactive = ['if', 'elif', 'else', 'endif', 'region', 'endregion', 'define', 'undef'];
    if (!this.isActive() && !parsedWhenInactive.includes(name) && KNOWN_DIRECTIVES.has(name)) return;
    switch (name) {
      case 'define':
      case 'undef': {
        this.defineOrUndefine(name, rest, row);
        return;
      }
      case 'if':
      case 'elif':
      case 'else':
      case 'endif': {
        this.conditional(name, rest, row);
        return;
      }
      case 'region': {
        this.blocks.push({ kind: 'region' });
        return;
      }
      case 'endregion': {
        if (this.blocks.at(-1)?.kind === 'region') this.blocks.pop();
        else this.unexpected(row);
        return;
      }
      case 'error': {
        this.error(row, 'CS1029', `#error: '${rest.trimEnd()}'`);
        return;
      }
      case 'line': {
        this.lineDirective(rest, row);
        return;
      }
      case 'warning':
      case 'pragma':
      case 'nullable': {
        // Warnings and nullable analysis change only the warnings.
        return;
      }
      default: {
        this.error(row, 'CS1024', 'プリプロセッサ ディレクティブが必要です');
      }
    }
  }

  private defineOrUndefine(name: 'define' | 'undef', rest: string, row: number): void {
    if (this.tokenSeen && this.isActive()) {
      this.error(
        row,
        'CS1032',
        'ファイルの最初のトークンの後でプリプロセッサのシンボルの定義または定義の解除を行えませんでした'
      );
      return;
    }
    const symbol = /^([\p{L}_][\p{L}\p{N}_]*)(.*)$/u.exec(rest.trimEnd());
    if (!symbol || symbol[1] === 'true' || symbol[1] === 'false') {
      this.error(row, 'CS1001', '識別子がありません');
      return;
    }
    const after = symbol[2].trim();
    if (after !== '' && !after.startsWith('//')) {
      this.error(row, 'CS1025', '単一行コメントか行末が必要です');
      return;
    }
    if (!this.isActive()) return;
    if (name === 'define') this.symbols.add(symbol[1]);
    else this.symbols.delete(symbol[1]);
  }

  /**
   * `#line`: a line number with an optional file, `default`, `hidden`, which keeps the mapping before it for the
   * diagnostics in the lines it hides, or the span form `(line,column)-(line,column) [offset] "file"`.
   */
  private lineDirective(rest: string, row: number): void {
    const { diagnostics, lineMap } = this;
    const next = row + 1;
    const keyword = /^(default|hidden)\b/.exec(rest)?.[1];
    if (keyword) {
      lineMap.add(next, keyword === 'default' ? next : lineMap.map(next));
      checkLineEnd(rest.slice(keyword.length), row, diagnostics);
      return;
    }
    const span = /^\(\s*(\d+)\s*,\s*(\d+)\s*\)\s*-\s*\(\s*(\d+)\s*,\s*(\d+)\s*\)\s*(\d+\s*)?/.exec(rest);
    const line = span ?? /^(\d+)\s*/.exec(rest);
    if (!line || Number(line[1]) === 0) {
      this.error(row, 'CS1576', '#line ディレクティブの行数が指定されていないか、無効です');
      return;
    }
    const [startLine, startColumn, endLine, endColumn] = (span?.slice(1, 5) ?? []).map(Number);
    if (span && (endLine < startLine || (endLine === startLine && endColumn < startColumn))) {
      this.error(row, 'CS8939', '#line ディレクティブの終了位置は、開始位置と同じかそれ以上でなければなりません');
      return;
    }
    const after = rest.slice(line[0].length);
    const file = /^"[^"]*"/.exec(after)?.[0];
    if (file === undefined && (span || (after.trimEnd() !== '' && !after.startsWith('//')))) {
      this.error(row, 'CS1578', '引用符付きのファイル名、単一行コメント、または行末が必要です');
      return;
    }
    lineMap.add(next, Number(line[1]) - 1);
    checkLineEnd(after.slice(file?.length ?? 0).trimStart(), row, diagnostics);
  }

  /** `#if`, `#elif`, `#else`, and `#endif`, which choose the branch whose lines stay. */
  private conditional(name: 'if' | 'elif' | 'else' | 'endif', rest: string, row: number): void {
    const { blocks, diagnostics, symbols } = this;
    if (name === 'if') {
      const parentActive = this.isActive();
      const value = parentActive ? evaluateCondition(rest, row, symbols, diagnostics) : false;
      blocks.push({ kind: 'if', taken: value, parentActive, hasElse: false });
      return;
    }
    const current = blocks.at(-1);
    if (current?.kind !== 'if' || (name !== 'endif' && current.hasElse)) {
      this.unexpected(row);
      return;
    }
    if (name === 'endif') {
      blocks.pop();
      checkLineEnd(rest, row, diagnostics);
      return;
    }
    const isCandidate = current.parentActive && !current.taken;
    if (name === 'else') {
      current.hasElse = true;
      current.active = isCandidate;
      checkLineEnd(rest, row, diagnostics);
    } else {
      // Roslyn parses an `#elif` of an active `#if` after a taken branch too, so its malformed condition is reported.
      const holds = current.parentActive && evaluateCondition(rest, row, symbols, diagnostics);
      current.active = isCandidate && holds;
    }
    if (current.active) current.taken = true;
  }
}

function isBranchActive(conditional: Conditional): boolean {
  if (conditional.active !== undefined) return conditional.active;
  return conditional.parentActive && conditional.taken;
}

/**
 * Applies a `#:` directive of a file-based app. Only `#:property` sets what the compiler does; the others bring in
 * NuGet packages, other projects, or another SDK, which a run cannot reach.
 */
// code-gauge-allow functionNcss -- One case per kind of syntax or value that the function handles.
function applyFileDirective(text: string, row: number, options: BuildOptions, symbols: Set<string>): void {
  const [kind, ...parts] = text.trim().split(/\s+/);
  const value = parts.join(' ');
  if (kind === 'package' || kind === 'project' || kind === 'sdk')
    unsupported({ row, column: 0 }, `\`#:${kind}\` ディレクティブ（外部のパッケージ・プロジェクト・SDK）`);
  if (kind !== 'property')
    throw new CompileError([{ row, message: `エラー: 認識されないディレクティブ '${kind}' です。` }]);
  const separator = value.indexOf('=');
  if (separator === -1) {
    throw new CompileError([
      {
        row,
        message:
          "エラー: プロパティ ディレクティブには、'#:property PropertyName=PropertyValue' のように '=' で区切られた 2 つの部分が必要です。",
      },
    ]);
  }
  const written = value.slice(0, separator).trim();
  // MSBuild property names are case-insensitive.
  const name = KNOWN_PROPERTIES.get(written.toLowerCase()) ?? written;
  const setting = value.slice(separator + 1).trim();
  const flag = setting.toLowerCase() === 'true';
  switch (name) {
    case 'AllowUnsafeBlocks': {
      options.allowUnsafe = flag;
      return;
    }
    case 'CheckForOverflowUnderflow': {
      options.checkOverflow = flag;
      return;
    }
    case 'InvariantGlobalization': {
      options.invariantGlobalization = flag;
      return;
    }
    case 'ImplicitUsings': {
      options.implicitUsings = ['enable', 'true'].includes(setting.toLowerCase());
      return;
    }
    case 'DefineConstants': {
      if (defineConstants(setting, symbols)) return;
      break;
    }
    case 'LangVersion': {
      if (LANGUAGE_VERSIONS.has(setting.toLowerCase())) return;
      break;
    }
    default: {
      if (IGNORED_PROPERTIES.has(name) || IGNORED_SETTINGS[name] === setting.toLowerCase()) return;
    }
  }
  unsupported({ row, column: 0 }, `\`#:property ${written}=${setting}\``);
}

/** The property names the directive handles, by their lowercase spelling. */
const KNOWN_PROPERTIES = new Map(
  [
    'AllowUnsafeBlocks',
    'CheckForOverflowUnderflow',
    'InvariantGlobalization',
    'ImplicitUsings',
    'DefineConstants',
    'LangVersion',
    ...IGNORED_PROPERTIES,
    ...Object.keys(IGNORED_SETTINGS),
  ].map((name) => [name.toLowerCase(), name])
);

/** Defines the symbols of a `DefineConstants` value, or returns false for one that only MSBuild can expand. */
function defineConstants(setting: string, symbols: Set<string>): boolean {
  if (setting.includes('$(')) return false;
  // The SDK adds `DEBUG` and the target framework's symbols to the constants a project defines, but not `TRACE`.
  symbols.delete('TRACE');
  for (const symbol of setting.split(/[;,\s]+/)) if (symbol !== '') symbols.add(symbol);
  return true;
}

function checkLineEnd(rest: string, row: number, diagnostics: SourceDiagnostic[]): void {
  const trimmed = rest.trimEnd();
  if (trimmed !== '' && !trimmed.startsWith('//'))
    diagnostics.push({ row, message: 'CS1025: 単一行コメントか行末が必要です' });
}

/** Evaluates a directive's condition (C# spec §6.5.3), reporting a malformed one as Roslyn does. */
function evaluateCondition(
  text: string,
  row: number,
  symbols: ReadonlySet<string>,
  diagnostics: SourceDiagnostic[]
): boolean {
  const tokens: string[] = [];
  const pattern = /\s*(\/\/.*$|\|\||&&|==|!=|[!()]|[\p{L}_][\p{L}\p{N}_]*|\S)/uy;
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    if (match[1].startsWith('//')) break;
    tokens.push(match[1]);
  }
  try {
    return new ConditionParser(tokens, row, symbols).parse();
  } catch (error) {
    if (!(error instanceof DirectiveError)) throw error;
    diagnostics.push(error.diagnostic);
    return false;
  }
}

/** A recursive-descent parser of a directive's condition: `||`, then `&&`, then `==` and `!=`, then `!` and `()`. */
/** How deep `(` and `!` may nest in a directive's condition, past which recursing would overflow the host's stack. */
const MAX_CONDITION_DEPTH = 256;

class ConditionParser {
  private index = 0;
  private depth = 0;

  constructor(
    private readonly tokens: string[],
    private readonly row: number,
    private readonly symbols: ReadonlySet<string>
  ) {}

  parse(): boolean {
    const value = this.or();
    if (this.index < this.tokens.length) this.fail('CS1025', '単一行コメントか行末が必要です');
    return value;
  }

  private fail(code: string, message: string): never {
    throw new DirectiveError({ row: this.row, message: `${code}: ${message}` });
  }

  private next(): string | undefined {
    return this.tokens[this.index];
  }

  private or(): boolean {
    let value = this.and();
    while (this.next() === '||') {
      this.index++;
      value = this.and() || value;
    }
    return value;
  }

  private and(): boolean {
    let value = this.equality();
    while (this.next() === '&&') {
      this.index++;
      value = this.equality() && value;
    }
    return value;
  }

  private equality(): boolean {
    let value = this.primary();
    while (this.next() === '==' || this.next() === '!=') {
      const isEqual = this.tokens[this.index++] === '==';
      value = isEqual ? value === this.primary() : value !== this.primary();
    }
    return value;
  }

  private primary(): boolean {
    const token = this.next();
    if (token === undefined) return this.fail('CS1517', '無効なプリプロセッサの式です');
    this.index++;
    if (token === '!' || token === '(') return this.nested(token);
    if (token === 'true' || token === 'false') return token === 'true';
    if (/^[\p{L}_]/u.test(token)) return this.symbols.has(token);
    this.index--;
    return this.fail('CS1517', '無効なプリプロセッサの式です');
  }

  /** The operand of a `!`, or a parenthesized condition, whose nesting is bounded; a failure ends the whole parse. */
  private nested(token: '!' | '('): boolean {
    if (++this.depth > MAX_CONDITION_DEPTH)
      unsupported({ row: this.row, column: 0 }, 'プリプロセッサの条件式の深い入れ子');
    const value = token === '!' ? !this.primary() : this.or();
    if (token === '(' && this.next() !== ')') this.fail('CS1026', ') が必要です');
    if (token === '(') this.index++;
    this.depth--;
    return value;
  }
}

class DirectiveError extends Error {
  constructor(readonly diagnostic: SourceDiagnostic) {
    super(diagnostic.message);
  }
}

/** What a multi-line token the scanner is inside expects next. */
type ScanState =
  | { kind: 'code'; braces: number }
  | { kind: 'blockComment' }
  | { kind: 'verbatim'; interpolated: boolean }
  | { kind: 'raw'; quotes: number; dollars: number }
  | { kind: 'regular'; interpolated: boolean };

/**
 * Follows the comments and strings that may span lines, so that `preprocess` knows which lines start in code, where
 * `#` begins a directive. An interpolation's hole is code inside a string, which the scanner nests as a stack.
 */
class LineScanner {
  private readonly stack: ScanState[] = [{ kind: 'code', braces: 0 }];

  get isInCode(): boolean {
    return this.stack.length === 1;
  }

  /** Scans a line, returning whether it holds a token, not just whitespace and comments. */
  scan(line: string): boolean {
    let hasToken = false;
    let index = 0;
    while (index < line.length) {
      const state = this.stack.at(-1) as ScanState;
      if (state.kind === 'code') {
        const step = this.scanCode(line, index, state);
        if (step === undefined) return hasToken;
        hasToken ||= step.isToken;
        index = step.index;
      } else if (state.kind === 'blockComment') {
        const end = line.indexOf('*/', index);
        if (end === -1) return hasToken;
        this.stack.pop();
        index = end + 2;
      } else index = state.kind === 'raw' ? this.scanRaw(line, index, state) : this.scanString(line, index, state);
    }
    // A regular string or character cannot go on past its line.
    const last = this.stack.at(-1) as ScanState;
    if (last.kind === 'regular') this.stack.pop();
    return hasToken;
  }

  /** One step in code: whitespace, a comment's start, or a token; undefined when a line comment ends the line. */
  private scanCode(
    line: string,
    index: number,
    state: Extract<ScanState, { kind: 'code' }>
  ): { index: number; isToken: boolean } | undefined {
    if (/\s/.test(line[index])) return { index: index + 1, isToken: false };
    if (line.startsWith('//', index)) return undefined;
    if (line.startsWith('/*', index)) {
      this.stack.push({ kind: 'blockComment' });
      return { index: index + 2, isToken: false };
    }
    return { index: this.scanCodeToken(line, index, state), isToken: true };
  }

  /** One step in a regular or verbatim string: an escape, a doubled quote, its end, or an interpolation's hole. */
  private scanString(line: string, index: number, state: Extract<ScanState, { kind: 'verbatim' | 'regular' }>): number {
    const char = line[index];
    if (state.kind === 'regular' && char === '\\') return index + 2;
    if (char === '"') {
      if (state.kind === 'verbatim' && line[index + 1] === '"') return index + 2;
      this.stack.pop();
      return index + 1;
    }
    if (state.interpolated && char === '{') {
      if (line[index + 1] === '{') return index + 2;
      this.stack.push({ kind: 'code', braces: 0 });
    }
    return index + 1;
  }

  /** One step in a raw string: its closing quotes, an interpolation's hole, or another character. */
  private scanRaw(line: string, index: number, state: Extract<ScanState, { kind: 'raw' }>): number {
    if (line.startsWith('"'.repeat(state.quotes), index)) {
      this.stack.pop();
      return index + state.quotes;
    }
    if (state.dollars > 0 && line.startsWith('{'.repeat(state.dollars), index)) {
      this.stack.push({ kind: 'code', braces: 0 });
      return index + state.dollars;
    }
    return index + 1;
  }

  private scanCodeToken(line: string, index: number, state: Extract<ScanState, { kind: 'code' }>): number {
    // A string's prefix of `$`s and an `@`, read in one pass; one before no quote, or any part of it, starts nothing.
    let end = index;
    while (line[end] === '$') end++;
    const isVerbatim = line[end] === '@';
    if (isVerbatim) end++;
    while (line[end] === '$') end++;
    let quoteEnd = end;
    while (line[quoteEnd] === '"') quoteEnd++;
    if (quoteEnd === end) return end > index ? end : this.scanCodeChar(line, index, state);
    const dollars = end - index - (isVerbatim ? 1 : 0);
    const quotes = quoteEnd - end;
    if (!isVerbatim && quotes >= 3) {
      this.stack.push({ kind: 'raw', quotes, dollars });
      return quoteEnd;
    }
    this.stack.push({ kind: isVerbatim ? 'verbatim' : 'regular', interpolated: dollars > 0 });
    return end + 1;
  }

  private scanCodeChar(line: string, index: number, state: Extract<ScanState, { kind: 'code' }>): number {
    const char = line[index];
    if (char === "'") {
      const end = /^'(\\.|[^'\\])*'?/.exec(line.slice(index));
      return index + (end?.[0].length ?? 1);
    }
    if (char === '{') state.braces++;
    else if (char === '}') {
      if (state.braces === 0 && this.stack.length > 1) {
        this.stack.pop();
        return index + 1;
      }
      state.braces--;
    }
    return index + 1;
  }
}
