import { type Language, Parser } from '@willbooster/web-tree-sitter';

import type { DeleteStatement, Expression, FunctionCall, Span, Statement } from '../ast';
import { SyntaxConverter, type SyntaxNode } from '../convert/converter';
import { SqlSyntaxError } from '../convert/syntaxError';
import { flattenChildren, isWord, namedChildren, spanOf, TokenCursor, unexpected } from '../convert/tokens';
import type { SqlSyntax } from '../dialect';
import { EXTRACT_FIELD, TRIM_FROM } from './functions';
import { hierarchicalClause, orderSiblingsBy, priorExpression } from './hierarchy';
import { markOuterJoinColumn, rewriteStatement, type Rewriting } from './rewrite';
import { alterTableColumns, createSequence, insertAll, merge, sequenceValue } from './statements';

/** Oracle's pseudo-columns that call a function, which the grammar reads as column names. */
const NILADIC_FUNCTIONS = new Set(['SYSDATE', 'SYSTIMESTAMP']);

/** The statements that may hold queries, which the rewrites of `rewrite.ts` apply to. */
const QUERY_STATEMENTS = [
  'select_statement',
  'insert_statement',
  'update_statement',
  'delete_statement',
  'create_table_statement',
  'create_view_statement',
];

export const oracleSyntax: Partial<SqlSyntax> = {
  statements: {
    ...Object.fromEntries(QUERY_STATEMENTS.map((type) => [type, convertAndRewrite])),
    merge_statement: (node, c) => rewriteStatement(merge(node, c), rewritingOf(node, c)),
    generic_statement: createSequence,
    alter_table_statement: alterTableColumns,
  },
  queryClauses: { order_by_clause: orderSiblingsBy },
  selectClauses: { hierarchical_clause: hierarchicalClause },
  expressions: {
    unary_expression: priorExpression,
    function_call: keywordCall,
    outer_join_column: outerJoinColumn,
    column_reference: (node, c) => sequenceValue(node, c) ?? niladicCall(node),
  },
};

/** Converts a statement as the common converter does, then applies Oracle's rewrites. */
function convertAndRewrite(node: SyntaxNode, c: SyntaxConverter): Statement {
  const statement =
    (node.type === 'delete_statement' && !hasFrom(node) ? deleteWithoutFrom(node, c) : undefined) ??
    (node.type === 'insert_statement' ? insertAll(node, c) : undefined) ??
    common(c).statement(node);
  return rewriteStatement(statement, rewritingOf(node, c));
}

function rewritingOf(node: SyntaxNode, c: SyntaxConverter): Rewriting {
  return {
    semantics: c.dialect.semantics,
    sourceText: ({ start, end }) => node.text.slice(start - node.startIndex, end - node.startIndex),
  };
}

const commonConverters = new WeakMap<SyntaxConverter, SyntaxConverter>();

/** A converter with Oracle's expression converters but the common statement converters. */
function common(c: SyntaxConverter): SyntaxConverter {
  let converter = commonConverters.get(c);
  if (!converter) {
    converter = new SyntaxConverter({ ...c.dialect, syntax: { ...c.dialect.syntax, statements: {} } });
    commonConverters.set(c, converter);
  }
  return converter;
}

function hasFrom(node: SyntaxNode): boolean {
  return flattenChildren(node).some((child) => isWord(child, 'FROM'));
}

/** `DELETE table [alias] [WHERE condition]`: Oracle lets `FROM` be left out. */
function deleteWithoutFrom(node: SyntaxNode, c: SyntaxConverter): DeleteStatement {
  const cursor = TokenCursor.of(node, new Set(['table_target', 'table']));
  cursor.expectKeyword('DELETE');
  const table = c.objectName(cursor.expectType('qualified_name', 'object_name', 'identifier', 'quoted_identifier'));
  const aliasNode = cursor.acceptType('identifier', 'quoted_identifier');
  let where: Expression | undefined;
  const whereNode = cursor.acceptType('where_clause');
  if (whereNode) {
    const clause = TokenCursor.of(whereNode);
    clause.expectKeyword('WHERE');
    where = c.expression(clause.expectNamed());
    clause.expectEnd();
  }
  cursor.expectEnd();
  return {
    kind: 'delete',
    table,
    alias: aliasNode ? c.identifier(aliasNode) : undefined,
    where,
    ...spanOf(node),
  };
}

/** `t.c(+)`, which marks the column of the table that an old-style outer join may leave without a matching row. */
function outerJoinColumn(node: SyntaxNode, c: SyntaxConverter): Expression {
  const [column, ...rest] = namedChildren(node);
  if (!column || rest.length > 0) throw unexpected(node);
  const expression = c.expression(column);
  if (expression.kind !== 'column') throw unexpected(node);
  return markOuterJoinColumn({ ...expression, ...spanOf(node) });
}

/** `SYSDATE` and `SYSTIMESTAMP`, which Oracle calls without parentheses. */
function niladicCall(node: SyntaxNode): Expression | undefined {
  const parts = flattenChildren(node);
  if (parts.length !== 1 || parts[0].type !== 'identifier') return undefined;
  const name = parts[0].text.toUpperCase();
  return NILADIC_FUNCTIONS.has(name) ? callOf(name, [], spanOf(node), spanOf(node)) : undefined;
}

/**
 * `TRIM([BOTH | LEADING | TRAILING] [c] FROM s)` and `EXTRACT(field FROM d)`. Oracle's grammar leaves the words of
 * such an argument loose, so the text on each side of `FROM` is read again as an expression.
 */
function keywordCall(node: SyntaxNode, c: SyntaxConverter): Expression | undefined {
  const name = node.childForFieldName('function')?.text.toUpperCase();
  if (name !== 'TRIM' && name !== 'EXTRACT') return undefined;
  const argumentList = node.childForFieldName('arguments');
  const argument = argumentList ? namedChildren(argumentList) : [];
  if (argument.length !== 1 || argument[0].type !== 'argument') return undefined;
  const from = argument[0].children.find((child) => isWord(child, 'FROM'));
  if (!from) return undefined;
  const source = sourceOf(node);
  const before = { start: argument[0].startIndex, end: from.startIndex };
  const after = { start: from.endIndex, end: argument[0].endIndex };
  const operand = reparsedExpression(node, source, after, c);
  const span = spanOf(node);
  const nameSpan = spanOf(node.childForFieldName('function') ?? node);
  if (name === 'EXTRACT') {
    const field = source.slice(before.start, before.end).trim().toUpperCase();
    if (!/^[A-Z]+$/.test(field)) throw unexpected(argument[0]);
    return callOf(EXTRACT_FIELD, [{ kind: 'literal', value: field, ...before }, operand], nameSpan, span);
  }
  const prefix = source.slice(before.start, before.end);
  const side = /^\s*(BOTH|LEADING|TRAILING)\b/i.exec(prefix);
  const characterStart = before.start + (side?.[0].length ?? 0);
  const character: Expression =
    source.slice(characterStart, before.end).trim() === ''
      ? { kind: 'literal', value: ' ', ...before }
      : reparsedExpression(node, source, { start: characterStart, end: before.end }, c);
  const sideName = (side?.[1].toUpperCase() ?? 'BOTH') as keyof typeof TRIM_FROM;
  return callOf(TRIM_FROM[sideName], [operand, character], nameSpan, span);
}

export function callOf(name: string, args: Expression[], nameSpan: Span, span: Span): FunctionCall {
  return {
    kind: 'function',
    name,
    nameSpan,
    arguments: args,
    star: false,
    distinct: false,
    filter: undefined,
    over: undefined,
    ...span,
  };
}

const sources = new WeakMap<object, string>();

function sourceOf(node: SyntaxNode): string {
  let source = sources.get(node.tree);
  if (source === undefined) {
    // The root node starts at the first token, so leading whitespace is restored to keep the nodes' offsets.
    const root = node.tree.rootNode;
    source = ' '.repeat(root.startIndex) + root.text;
    sources.set(node.tree, source);
  }
  return source;
}

const parsers = new WeakMap<Language, Parser>();

/**
 * Reads `span` of the source as one expression. The text is parsed behind `SELECT` and padded so that it keeps its
 * offsets, which keeps the spans of what it converts to.
 */
function reparsedExpression(node: SyntaxNode, source: string, span: Span, c: SyntaxConverter): Expression {
  const text = source.slice(span.start, span.end);
  const keyword = 'SELECT ';
  if (text.trim() === '' || span.start < keyword.length) throw new SqlSyntaxError('書き方に誤りがあります。', span);
  const { language } = node.tree;
  let parser = parsers.get(language);
  if (!parser) {
    parser = new Parser();
    parser.setLanguage(language);
    parsers.set(language, parser);
  }
  const padded = `${' '.repeat(span.start - keyword.length)}${keyword}${text}`;
  const tree = parser.parse(padded);
  try {
    const statement = tree?.rootNode.namedChildren[0];
    const core = statement?.namedChildren[0];
    const items = core ? namedChildren(core) : [];
    const item = items.length === 1 && items[0].type === 'select_item' ? namedChildren(items[0]) : [];
    if (!tree || tree.rootNode.hasError || tree.rootNode.namedChildren.length !== 1 || item.length !== 1) {
      throw new SqlSyntaxError(`「${text.trim()}」は、この採点環境では使えません。`, span);
    }
    return c.expression(item[0]);
  } finally {
    tree?.delete();
  }
}
