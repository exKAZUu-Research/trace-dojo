import type { SourceDiagnostic } from '../interpreter/diagnostics';
import { type IndentationError, lastRow, type LogicalLine } from './indentation';

/**
 * Completes unfinished headers and try suites to distinguish their missing colon or handler from earlier errors.
 *
 * @param syntaxErrorsOf The syntax errors of a text that has no indentation error.
 */
export function findFirstSyntaxError(
  source: string,
  lines: LogicalLine[],
  syntaxErrorsOf: (text: string) => SourceDiagnostic[],
  indentationError?: IndentationError
): SourceDiagnostic[] | undefined {
  const before = lines.slice(0, indentationError?.lineIndex);
  const pendingTries: LogicalLine[] = [];
  for (const [index, line] of before.entries()) {
    const missing = advanceTryStatements(source, pendingTries, line);
    const syntaxError = missing ?? (pendingTries.length > 0 ? line.misplacedClause : undefined) ?? line.tokenError;
    if (syntaxError) {
      if (
        syntaxError === line.tokenError &&
        syntaxErrorsOf(codeBefore(source, lines, before.slice(0, index + 1))).length === 0
      )
        continue;
      const errors = syntaxErrorsOf(codeBefore(source, lines, before.slice(0, index)));
      return errors.length > 0 ? errors : [syntaxError];
    }
    const error = missingColonError(source, line, lines[index + 1], pendingTries, syntaxErrorsOf);
    if (error) return error;
  }
  return completedPrefixErrors(source, lines, before, pendingTries, syntaxErrorsOf, indentationError);
}

function completedPrefixErrors(
  source: string,
  lines: LogicalLine[],
  before: LogicalLine[],
  pendingTries: LogicalLine[],
  syntaxErrorsOf: (text: string) => SourceDiagnostic[],
  indentationError?: IndentationError
): SourceDiagnostic[] | undefined {
  const last = before.at(-1);
  if (!last) return undefined;
  if (!indentationError && (pendingTries.length === 0 || last.opensBlock)) return undefined;
  const errors = syntaxErrorsOf(codeBefore(source, lines, before));
  // An error found only in the completion is one of the last line.
  for (const error of errors) error.row = Math.min(error.row, last.endRow);
  if (errors.length > 0) return errors;
  return indentationError ? undefined : [missingHandler(lastRow(source))];
}

function missingColonError(
  source: string,
  line: LogicalLine,
  next: LogicalLine | undefined,
  pendingTries: LogicalLine[],
  syntaxErrorsOf: (text: string) => SourceDiagnostic[]
): SourceDiagnostic[] | undefined {
  const header = headerWithoutColon(source, line, next);
  if (!header) return undefined;
  const completed = source.slice(0, header.end) + ':\n' + body(source, line) + finallyClauses(source, pendingTries);
  const errors = syntaxErrorsOf(completed);
  if (errors.length === 0) return [{ row: header.row, message: header.message }];
  return errors.some((error) => error.row < line.row) ? errors : undefined;
}

interface Header {
  /** The offset where the colon belongs. */
  end: number;
  row: number;
  message: string;
}

const HEADER_PATTERN =
  /^(?<keyword>if|elif|else|for|while|def|class|with|try|except|finally|async|match|case)(?![\p{L}\p{N}_])/u;
/** A clause keyword that only a colon may follow, followed by something else. */
const BARE_CLAUSE_PATTERN = /^(?:else|try|finally)[ \t]*(?![:#\\])\S/;
/** `match` followed by what cannot continue an expression that starts with a variable of that name. */
const MATCH_STATEMENT_PATTERN = /^match[ \t]+[\p{L}\p{N}_'"]/u;

/** A logical line that may be the header of a compound statement written without its colon. */
function headerWithoutColon(source: string, line: LogicalLine, next: LogicalLine | undefined): Header | undefined {
  const text = source.slice(line.start, line.end);
  const keyword = HEADER_PATTERN.exec(text)?.groups?.keyword;
  if (keyword === undefined) return undefined;
  if (BARE_CLAUSE_PATTERN.test(text)) {
    const message = `「${keyword}」のすぐ後に「:」が足りません。`;
    return { end: line.start + keyword.length, row: line.row, message };
  }
  if (line.hasColon) return undefined;
  const isIndentedNext = next !== undefined && next.indent.column > line.indent.column;
  if (keyword === 'match' && !isIndentedNext && !MATCH_STATEMENT_PATTERN.test(text)) return undefined;
  return { end: line.end, row: line.endRow, message: `「${keyword}」で始まる行の終わりに「:」が足りません。` };
}

/** The source up to an index in a line, completed so that only an error it already had remains. */
export function codeThrough(source: string, lines: LogicalLine[], line: LogicalLine, end: number): string {
  const before = lines.slice(0, lines.indexOf(line) + 1);
  return `${source.slice(0, end)}\n${completion(source, line)}${closeTryStatements(source, before)}`;
}

/** The source before the lines after `before`, completed so that only an error it already had remains. */
function codeBefore(source: string, lines: LogicalLine[], before: LogicalLine[]): string {
  const last = before.at(-1);
  if (!last) return '';
  const next = lines.at(before.length);
  const text = next ? source.slice(0, next.offset) : `${source}\n`;
  return text + completion(source, last) + closeTryStatements(source, before);
}

/** What the statement a line starts still needs after the line. */
function completion(source: string, line: LogicalLine): string {
  if (source[line.start] === '@') return `${indentation(source, line)}def f():\n${body(source, line)}`;
  return line.opensBlock ? body(source, line) : '';
}

/** A body for the block a header opens. */
function body(source: string, header: LogicalLine): string {
  const indent = indentation(source, header);
  // A match statement's body must consist of case clauses.
  if (/^\s*match\b/.test(source.slice(header.start))) return `${indent} case _:\n${indent}  pass\n`;
  return `${indent} pass\n`;
}

/** `finally` clauses for the `try` statements whose handlers come after the last of the lines. */
function closeTryStatements(source: string, lines: LogicalLine[]): string {
  const open: LogicalLine[] = [];
  for (const line of lines) advanceTryStatements(source, open, line);
  return finallyClauses(source, open);
}

function finallyClauses(source: string, open: LogicalLine[]): string {
  return open
    .toReversed()
    .map((line) => `${indentation(source, line)}finally:\n${body(source, line)}`)
    .join('');
}

function advanceTryStatements(source: string, open: LogicalLine[], line: LogicalLine): SourceDiagnostic | undefined {
  const text = source.slice(line.start, line.end);
  let missing: SourceDiagnostic | undefined;
  while (open.length > 0 && line.indent.column <= (open.at(-1) as LogicalLine).indent.column) {
    const closed = open.pop() as LogicalLine;
    if (line.indent.column === closed.indent.column && /^(?:except|finally)(?![\p{L}\p{N}_])/u.test(text)) break;
    missing ??=
      line.indent.column === closed.indent.column && /^else(?![\p{L}\p{N}_])/u.test(text)
        ? { row: line.row, message: 'try に else を書くときは、except も書いてください。' }
        : missingHandler(line.row);
  }
  if (/^try(?![\p{L}\p{N}_])/u.test(text)) open.push(line);
  return missing;
}

export const MISSING_HANDLER = 'try 文には、except か finally の節が必要です。';

function missingHandler(row: number): SourceDiagnostic {
  return { row, message: MISSING_HANDLER };
}

function indentation(source: string, line: LogicalLine): string {
  return source.slice(line.offset, line.start);
}
