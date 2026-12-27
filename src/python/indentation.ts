import type { SourceDiagnostic } from '../interpreter/diagnostics';

const MAX_INDENT_LEVELS = 100;
/** CPython's tokenizer's MAXLEVEL: the brackets, and the braces of f-string replacement fields, one may nest. */
const MAX_BRACKET_LEVELS = 200;
/** CPython's tokenizer's MAXFSTRINGLEVEL, the f-strings and t-strings nested inside one another it refuses. */
const MAX_FSTRING_LEVELS = 150;

interface Indent {
  column: number;
  /** The column counting a tab as one, which must order lines alike, or the indentation is ambiguous. */
  altColumn: number;
}

export interface IndentationError {
  kind: 'SyntaxError' | 'IndentationError';
  diagnostic: SourceDiagnostic;
  /** The index of the logical line where the error is found, or the number of lines for one at the end. */
  lineIndex: number;
}

/**
 * Finds the first indentation error CPython's tokenizer and parser report: an unexpected indent, a missing indented
 * block, a dedent to no enclosing level, or tabs and spaces mixed ambiguously, or a lexical error that stops tokenization.
 */
export function findIndentationError(
  source: string,
  lines: LogicalLine[],
  lexicalError?: SourceDiagnostic
): IndentationError | undefined {
  const stack: Indent[] = [{ column: 0, altColumn: 0 }];
  let previous: LogicalLine | undefined;
  for (const [lineIndex, line] of lines.entries()) {
    const diagnostic = indentError(stack, line, previous);
    if (diagnostic) return { kind: 'IndentationError', diagnostic, lineIndex };
    if (previous?.opensBlock && previous.firstWord === 'match' && line.firstWord !== 'case') {
      return { kind: 'SyntaxError', diagnostic: matchBodyError(previous, lines, lineIndex), lineIndex };
    }
    // A clause where none may stand is the parser's error, which comes before the indentation of the lines after it.
    if (line.misplacedClause) return undefined;
    previous = line;
  }
  if (lexicalError) return { kind: 'SyntaxError', diagnostic: lexicalError, lineIndex: Math.max(0, lines.length - 1) };
  // At the end of the input, CPython reports the last line.
  if (previous?.isDecorator)
    return {
      kind: previous.indent.column === 0 ? 'SyntaxError' : 'IndentationError',
      diagnostic: { row: lastRow(source), message: 'デコレータの後には関数かクラスの定義が必要です。' },
      lineIndex: lines.length,
    };
  if (!previous?.opensBlock) return undefined;
  return {
    kind: 'IndentationError',
    diagnostic: { row: lastRow(source), message: expectedBlock(previous) },
    lineIndex: lines.length,
  };
}

function matchBodyError(header: LogicalLine, lines: LogicalLine[], first: number): SourceDiagnostic {
  const start = lines[first];
  for (let index = first + 1; index < lines.length; index++) {
    const line = lines[index];
    if (line.indent.column < start.indent.column) break;
    if (line.indent.column === start.indent.column && line.firstWord === 'case' && line.hasColon)
      return { row: start.row, message: 'match 文では、最初の case の前に文を書けません。' };
  }
  return { row: header.row, message: 'match 文の中には、case を1つ以上書いてください。' };
}

/** The error a line's indentation makes after `previous`, keeping `stack` the indentation levels open. */
function indentError(
  stack: Indent[],
  line: LogicalLine,
  previous: LogicalLine | undefined
): SourceDiagnostic | undefined {
  const top = stack.at(-1) as Indent;
  const { indent, row } = line;
  if (indent.column > top.column) {
    if (indent.altColumn <= top.altColumn) return { row, message: TAB_MESSAGE };
    if (!previous?.opensBlock) return { row, message: 'ここで字下げ（インデント）を始めることはできません。' };
    stack.push(indent);
    return stack.length > MAX_INDENT_LEVELS ? { row, message: '字下げ（インデント）が深すぎます。' } : undefined;
  }
  if (previous?.opensBlock) return { row, message: expectedBlock(previous) };
  if (previous?.isDecorator && indent.column < top.column) {
    return { row, message: 'デコレータの後の行の字下げ（インデント）を戻すことはできません。' };
  }
  while (indent.column < (stack.at(-1) as Indent).column) stack.pop();
  const level = stack.at(-1) as Indent;
  if (indent.column !== level.column) {
    return { row, message: '字下げ（インデント）が、外側のどの行の字下げとも合っていません。' };
  }
  return indent.altColumn === level.altColumn ? undefined : { row, message: TAB_MESSAGE };
}

const TAB_MESSAGE = '字下げ（インデント）に、タブとスペースが紛らわしく混ざっています。';

/** The row CPython reports for the end of the source: the last line, which a final line break does not start. */
export function lastRow(source: string): number {
  return Math.max(0, source.replace(/(?:\r\n|[\r\n])$/, '').split(/\r\n|[\r\n]/).length - 1);
}

export function clauseIndentationMessage(keyword: string): string {
  return `${keyword} は、対応する文と同じ字下げで書いてください。`;
}

function expectedBlock(opener: LogicalLine): string {
  return `${opener.row + 1}行目の : の後には、字下げ（インデント）した本体が必要です。`;
}

export interface LogicalLine {
  firstWord: string;
  row: number;
  /** The row of the line's last token, which differs from `row` for a line continued over several rows. */
  endRow: number;
  /** The offset of the line's first character, which starts its indentation. */
  offset: number;
  /** The offsets of the line's first token and of the end of its last token. */
  start: number;
  end: number;
  indent: Indent;
  /** Whether the line is a compound statement's header, ending with a colon outside brackets, which opens a block. */
  opensBlock: boolean;
  /** Whether the line has a colon outside brackets and strings. */
  hasColon: boolean;
  misplacedClause?: SourceDiagnostic;
  tokenError?: SourceDiagnostic;
  /** Whether the line is a decorator, which the next line must follow at the same indentation. */
  isDecorator: boolean;
}

/**
 * Splits a source into its logical lines, skipping blank lines and lines holding only a comment, up to the line where
 * the tokenizer stops.
 */
export function logicalLines(source: string): { lines: LogicalLine[]; lexicalError?: SourceDiagnostic } {
  const lines: LogicalLine[] = [];
  const scanner = new Scanner(source);
  const previous = new Map<number, string>();
  while (!scanner.done) {
    const offset = scanner.offset;
    const indent = scanner.readIndent();
    const row = scanner.row;
    const start = scanner.offset;
    const ch = scanner.peek();
    if (ch === '\n' || ch === '\r' || ch === '#' || ch === undefined) {
      scanner.skipLine();
      continue;
    }
    const keyword = scanner.peekWord();
    try {
      const { lastToken, ...tokens } = scanner.readLogicalLine();
      const clauseHeader =
        keyword === 'async' &&
        /^async(?:[ \t\f]|\\(?:\r\n|[\r\n]))+for(?![\p{L}\p{N}_])/u.test(source.slice(start, tokens.end))
          ? 'for'
          : keyword;
      const misplacedClause = recordClauseHeader(previous, indent.column, clauseHeader, row);
      const opensBlock = lastToken === ':' && BLOCK_KEYWORDS.has(keyword) && !misplacedClause;
      lines.push({
        row,
        offset,
        start,
        firstWord: keyword,
        indent,
        opensBlock,
        isDecorator: ch === '@',
        misplacedClause,
        ...tokens,
      });
    } catch (error) {
      if (!(error instanceof TokenizationError)) throw error;
      lines.push({
        firstWord: keyword,
        row,
        endRow: scanner.row,
        offset,
        start,
        end: scanner.offset,
        indent,
        opensBlock: false,
        hasColon: false,
        isDecorator: false,
      });
      return { lines, lexicalError: { row: error.row, message: error.message } };
    }
  }
  return { lines };
}

/** The headers a clause such as `else` continues, which must come before it at its indentation. */
const CLAUSE_HEADERS = new Map<string, readonly string[]>([
  ['elif', ['if', 'elif']],
  ['else', ['if', 'elif', 'for', 'while', 'try', 'except']],
  ['except', ['try', 'except']],
  ['finally', ['try', 'except', 'try-else']],
]);

function recordClauseHeader(
  previous: Map<number, string>,
  column: number,
  keyword: string,
  row: number
): SourceDiagnostic | undefined {
  const header = previous.get(column);
  const eligible = CLAUSE_HEADERS.get(keyword);
  let misplaced: SourceDiagnostic | undefined;
  if (eligible && !eligible.includes(header ?? '')) {
    const hasHeader = [...previous.values()].some(
      (candidate) => eligible.includes(candidate) && !(keyword === 'else' && candidate === 'try')
    );
    misplaced = {
      row,
      message: hasHeader ? clauseIndentationMessage(keyword) : `${keyword} に対応する文がありません。`,
    };
  }
  for (const depth of previous.keys()) if (depth > column) previous.delete(depth);
  previous.set(column, keyword === 'else' && header === 'except' ? 'try-else' : keyword);
  return misplaced;
}

/** The keywords that begin the headers of compound statements and their clauses. */
const BLOCK_KEYWORDS = new Set([
  'if',
  'elif',
  'else',
  'for',
  'while',
  'try',
  'except',
  'finally',
  'with',
  'def',
  'class',
  'async',
  'match',
  'case',
]);

class TokenizationError extends Error {
  constructor(
    readonly row: number,
    message: string
  ) {
    super(message);
  }
}

interface Delimiter {
  token: string;
  row: number;
}

interface LineTokens {
  tokenError?: SourceDiagnostic;
  lastToken: string;
  end: number;
  endRow: number;
  hasColon: boolean;
}

class Scanner {
  private index = 0;
  row = 0;
  /** The brackets and f-string replacement fields open at the scanned point of the logical line. */
  private bracketLevel = 0;
  private tokenError?: SourceDiagnostic;
  private fstringLevel = 0;

  constructor(private readonly source: string) {}

  get offset(): number {
    return this.index;
  }

  /** The name or keyword at the current position, if any. */
  peekWord(): string {
    return /^[\p{L}_][\p{L}\p{N}_]*/u.exec(this.source.slice(this.index, this.index + 20))?.[0] ?? '';
  }

  get done(): boolean {
    return this.index >= this.source.length;
  }

  peek(offset = 0): string | undefined {
    return this.source[this.index + offset];
  }

  private advance(): string {
    const ch = this.source[this.index++];
    if (ch === '\n') this.row++;
    return ch;
  }

  // code-gauge-allow duplicateLines -- The tokenize module's tokenizer measures a line's indentation alike.
  readIndent(): Indent {
    let column = 0;
    let altColumn = 0;
    for (;;) {
      const ch = this.peek();
      if (ch === ' ') {
        column++;
        altColumn++;
      } else if (ch === '\t') {
        column = (Math.floor(column / 8) + 1) * 8;
        altColumn++;
      } else if (ch === '\f') {
        column = 0;
        altColumn = 0;
      } else {
        return { column, altColumn };
      }
      this.index++;
    }
  }

  skipLine(): void {
    while (!this.done && this.peek() !== '\n') this.index++;
    if (!this.done) this.advance();
  }

  /** Reads to the end of a logical line, describing its tokens outside comments. */
  // code-gauge-allow functionCognitiveComplexity -- Follows how CPython's tokenizer joins the physical lines of a logical line.
  readLogicalLine(): LineTokens {
    this.bracketLevel = 0;
    this.tokenError = undefined;
    const tokens: LineTokens = { lastToken: '', end: this.index, endRow: this.row, hasColon: false };
    const delimiters: Delimiter[] = [];
    while (!this.done) {
      const ch = this.peek() as string;
      if (ch === '\n') {
        this.advance();
        if (delimiters.length === 0) break;
        continue;
      }
      if (this.skipTrivia(ch)) continue;
      if (this.skipStringLiteral()) {
        tokens.lastToken = 'string';
      } else {
        this.trackDelimiter(ch, delimiters);
        if (ch === ':' && delimiters.length === 0 && this.peek(1) !== '=') tokens.hasColon = true;
        this.index++;
        tokens.lastToken = ch;
      }
      tokens.end = this.index;
      tokens.endRow = this.row;
    }
    const unclosed = delimiters.at(-1);
    tokens.tokenError = this.tokenError;
    if (unclosed) tokens.tokenError ??= { row: unclosed.row, message: '括弧が閉じていません。' };
    return tokens;
  }

  private trackDelimiter(ch: string, delimiters: Delimiter[]): void {
    if ('([{'.includes(ch)) {
      delimiters.push({ token: ch, row: this.row });
      this.openBracket();
    }
    if (')]}'.includes(ch)) {
      const opener = delimiters.pop();
      if (!opener) {
        this.tokenError ??= { row: this.row, message: `「${ch}」に対応する開き括弧がありません。` };
        return;
      }
      this.bracketLevel--;
      if ('([{'.indexOf(opener.token) !== ')]}'.indexOf(ch))
        this.tokenError ??= { row: this.row, message: `「${ch}」は「${opener.token}」に対応していません。` };
    }
  }

  private openBracket(): void {
    this.bracketLevel++;
    if (this.bracketLevel > MAX_BRACKET_LEVELS) {
      throw new TokenizationError(this.row, `括弧の入れ子が深すぎます（${MAX_BRACKET_LEVELS} 段まで）。`);
    }
  }

  /** Skips a comment, a line continuation, or a whitespace character starting at `ch`, telling whether it did. */
  private skipTrivia(ch: string): boolean {
    if (ch === '#') {
      while (!this.done && this.peek() !== '\n') this.index++;
      return true;
    }
    if (ch === '\\' && (this.peek(1) === '\n' || (this.peek(1) === '\r' && this.peek(2) === '\n'))) {
      this.index++;
      if (this.peek() === '\r') this.index++;
      if (this.index + 1 === this.source.length)
        throw new TokenizationError(this.row, '行を続けるバックスラッシュの後に、次の行が必要です。');
      this.advance();
      return true;
    }
    if (/\s/.test(ch)) {
      this.advance();
      return true;
    }
    return false;
  }

  /** Skips a string literal with its prefix if one starts next, telling whether it did. */
  private skipStringLiteral(): boolean {
    const stringStart = /(?:(?<![\p{ID_Continue}!])[rRbBuUfFtT]{1,2})?(?=['"])/uy;
    stringStart.lastIndex = this.index;
    const prefix = stringStart.exec(this.source);
    if (!prefix) return false;
    this.index += prefix[0].length;
    this.readString(/[ft]/i.test(prefix[0]), /r/i.test(prefix[0]));
    return true;
  }

  /** Skips a string literal whose opening quote is next, including the expressions an f-string holds. */
  private readString(isFormatted: boolean, isRaw: boolean): void {
    if (isFormatted && ++this.fstringLevel >= MAX_FSTRING_LEVELS) {
      throw new TokenizationError(this.row, `f 文字列の入れ子が深すぎます（${MAX_FSTRING_LEVELS - 1} 段まで）。`);
    }
    try {
      const startRow = this.row;
      if (!this.readStringBody(isFormatted, isRaw))
        this.tokenError ??= { row: startRow, message: '文字列の終わりの引用符が足りません。' };
    } finally {
      if (isFormatted) this.fstringLevel--;
    }
  }

  // code-gauge-allow functionCognitiveComplexity -- One case per escape and quote rule of string literals.
  private readStringBody(isFormatted: boolean, isRaw: boolean): boolean {
    const quote = this.peek() as string;
    const isTriple = this.peek(1) === quote && this.peek(2) === quote;
    const delimiter = isTriple ? quote.repeat(3) : quote;
    this.index += delimiter.length;
    while (!this.done) {
      if (this.source.startsWith(delimiter, this.index)) {
        this.index += delimiter.length;
        return true;
      }
      const ch = this.peek() as string;
      if (ch === '\n' && !isTriple) return false;
      if (ch === '\\') {
        this.skipStringEscape(quote, isRaw);
        continue;
      }
      if (isFormatted && ch === '{') {
        if (this.peek(1) === '{') {
          this.index += 2;
          continue;
        }
        this.readReplacementField(delimiter);
        continue;
      }
      this.advance();
    }
    return false;
  }

  private skipStringEscape(quote: string, isRaw: boolean): void {
    this.advance();
    if (this.peek() === '\r' && this.peek(1) === '\n') this.advance();
    const next = this.peek();
    if (next !== undefined && (!isRaw || next === quote || next === '\\' || next === '\n')) this.advance();
  }

  private readReplacementField(delimiter: string): void {
    this.openBracket();
    this.index++;
    this.readInterpolation(delimiter);
    this.bracketLevel--;
  }

  /** Skips the expression of an f-string's replacement field, up to its closing brace. */
  private readInterpolation(delimiter: string): void {
    const delimiters: Delimiter[] = [];
    while (!this.done) {
      const ch = this.peek() as string;
      if (this.skipTrivia(ch) || this.skipInterpolationString(delimiter, delimiters.length)) continue;
      if (delimiters.length === 0 && ch === ':') {
        this.index++;
        this.readFormatSpec(delimiter);
        return;
      }
      if (delimiters.length === 0 && ch === '}') {
        this.index++;
        return;
      }
      this.trackDelimiter(ch, delimiters);
      this.advance();
    }
  }
  private skipInterpolationString(delimiter: string, depth: number): boolean {
    const row = this.row;
    const outerQuote = depth === 0 && !this.tokenError && this.source.startsWith(delimiter, this.index);
    if (!this.skipStringLiteral()) return false;
    if (outerQuote && this.tokenError) this.tokenError = this.missingFieldBrace(row);
    return true;
  }

  private readFormatSpec(delimiter: string): void {
    while (!this.done) {
      if (this.source.startsWith(delimiter, this.index)) {
        this.tokenError ??= this.missingFieldBrace(this.row);
        return;
      }
      if (this.peek() === '\\') this.skipStringEscape(delimiter[0], true);
      else if (this.peek() === '{') this.readReplacementField(delimiter);
      else if (this.advance() === '}') return;
    }
  }
  private missingFieldBrace(row: number): SourceDiagnostic {
    return { row, message: 'f 文字列の式を閉じる「}」が足りません。' };
  }
}
