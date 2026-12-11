import type { Node, Parser } from '@willbooster/web-tree-sitter';

import { CompileError, diagnosticIndex } from '../interpreter/diagnostics';
import { loadParser, parseSource, parseTree } from '../interpreter/treeSitter';
import type { Statement } from './ast';
import { SyntaxConverter } from './convert/converter';
import { SqlSyntaxError } from './convert/syntaxError';
import type { SqlDialect, SqlGrammar } from './dialect';

const parsers = new Map<SqlGrammar, Promise<Parser>>();

/** Loads a grammar once per process. */
export function loadSqlParser(grammar: SqlGrammar): Promise<Parser> {
  let parser = parsers.get(grammar);
  if (!parser) {
    parser = loadParser(`@willbooster/tree-sitter-sql/tree-sitter-${grammar}.wasm`);
    parsers.set(grammar, parser);
  }
  return parser;
}

/** A problem in SQL source that stops it before it runs, located by an offset into the source. */
export class SqlSourceError extends Error {
  constructor(
    readonly index: number,
    message: string
  ) {
    super(message);
    this.name = 'SqlSourceError';
  }
}

const MISSING_TOKEN_NAMES = new Map([
  ['identifier', '名前'],
  ['numeric_literal', '数'],
  ['string_literal', '文字列'],
]);

/** Parses a script of statements into `ast.ts`, throwing a {@link SqlSourceError} for what it cannot read. */
export function parseSql(parser: Parser, dialect: SqlDialect, source: string, progress?: () => void): Statement[] {
  const converter = new SyntaxConverter(dialect);
  try {
    return parseSource(parser, source, missingTokenName, (root) => converter.statements(root), { progress });
  } catch (error) {
    if (error instanceof SqlSyntaxError) throw new SqlSourceError(error.span.start, error.message);
    if (error instanceof CompileError) {
      const [first] = error.diagnostics;
      throw new SqlSourceError(diagnosticIndex(first) ?? rowStart(source, first.row), first.message);
    }
    throw error;
  }
}

/**
 * Error recovery fills a missing expression with a column name, which names what learners left out only where they
 * meant one; a missing condition, as after a bare `WHERE` or `AND`, is named as such.
 */
function missingTokenName(missing: Node): string | undefined {
  const reference = missing.parent;
  const isWholeExpression = reference?.type === 'column_reference' && reference.childCount === 1;
  if (missing.type === 'identifier' && isWholeExpression && isCondition(reference)) return '条件';
  return MISSING_TOKEN_NAMES.get(missing.type);
}

function isCondition(expression: Node): boolean {
  const { parent } = expression;
  if (!parent) return false;
  if (parent.childForFieldName('condition')?.equals(expression)) return true;
  const operator = parent.childForFieldName('operator')?.type.toUpperCase();
  return operator === 'AND' || operator === 'OR' || operator === 'NOT';
}

/** The offsets where each statement of `source` starts after the first, for numbering statements in messages. */
export function statementBoundaries(parser: Parser, source: string): number[] {
  const tree = parseTree(parser, source);
  try {
    return tree.rootNode.descendantsOfType(';').map((node) => node.endIndex);
  } finally {
    tree.delete();
  }
}

function rowStart(source: string, row: number): number {
  let index = 0;
  for (let current = 0; current < row; current++) {
    const next = source.indexOf('\n', index);
    if (next === -1) return source.length;
    index = next + 1;
  }
  return index;
}
