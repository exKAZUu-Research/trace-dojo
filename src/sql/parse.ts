import type { Parser } from '@willbooster/web-tree-sitter';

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

const MISSING_TOKEN_NAMES: Record<string, string> = {
  identifier: '名前',
  numeric_literal: '数',
  string_literal: '文字列',
};

/** Parses a script of statements into `ast.ts`, throwing a {@link SqlSourceError} for what it cannot read. */
export function parseSql(parser: Parser, dialect: SqlDialect, source: string, progress?: () => void): Statement[] {
  const converter = new SyntaxConverter(dialect);
  try {
    return parseSource(parser, source, MISSING_TOKEN_NAMES, (root) => converter.statements(root), { progress });
  } catch (error) {
    if (error instanceof SqlSyntaxError) throw new SqlSourceError(error.span.start, error.message);
    if (error instanceof CompileError) {
      const [first] = error.diagnostics;
      throw new SqlSourceError(diagnosticIndex(first) ?? rowStart(source, first.row), first.message);
    }
    throw error;
  }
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
