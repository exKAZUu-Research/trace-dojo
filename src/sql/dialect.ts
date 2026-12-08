// oxlint-disable unicorn/no-null -- SQL NULL is represented as null, apart from undefined for an absent value.
import type { Expression, Identifier, Query, Statement, TableSource, TypeName } from './ast';
import type { SyntaxConverter, SyntaxNode } from './convert/converter';
import { type DateArithmetic, standardDateArithmetic } from './dates';
import { standardFunctions } from './functions';
import type { SqlFunctions } from './functions';
import { type SqlType, standardColumnType } from './types';
import { type SqlValue, textOf } from './values';

/** The grammars of `@willbooster/tree-sitter-sql`, one per database. */
export const SQL_GRAMMARS = ['sqlite', 'postgresql', 'mysql', 'oracle'] as const;
export type SqlGrammar = (typeof SQL_GRAMMARS)[number];

/**
 * What one database does differently. The converter, the compiler, the constraint checks, the storage, and the shape of
 * results read it instead of assuming one database. {@link standardDialect} follows the SQL standard; each database's
 * dialect replaces what that database does otherwise.
 */
export interface SqlDialect {
  grammar: SqlGrammar;
  /** How the database writes things (absorbed when converting the grammar's tree into `ast.ts`). */
  syntax: SqlSyntax;
  /** What the database means by what it reads (absorbed when compiling the tree into closures). */
  semantics: SqlSemantics;
}

/**
 * Converters of the grammar's nodes that the dialect adds or puts before the common ones, keyed by node type. A
 * converter returning `undefined` leaves the node to the common converter.
 */
export interface SqlSyntax {
  statements: Readonly<Record<string, NodeConverter<Statement>>>;
  expressions: Readonly<Record<string, NodeConverter<Expression>>>;
  tableSources: Readonly<Record<string, NodeConverter<TableSource>>>;
  /**
   * Clauses that follow a query's body, such as `LIMIT`, which update the query in place and return whether they
   * recognized the node.
   */
  queryClauses: Readonly<Record<string, (node: SyntaxNode, query: Query, converter: SyntaxConverter) => boolean>>;
}

export type NodeConverter<T> = (node: SyntaxNode, converter: SyntaxConverter) => T | undefined;

export interface SqlSemantics {
  /** The name a database keeps for an identifier, which finds tables and columns and names the result's columns. */
  identifierName: (identifier: Identifier) => string;
  /**
   * The key that finds a table or column by its name: names with equal keys are the same object. Databases whose
   * names ignore case return the name in one case here.
   */
  identifierKey: (name: string) => string;
  /** The name of a result column that is not a plain column reference, given the expression's source text. */
  expressionColumnName: (expression: Expression, sourceText: string) => string;
  /** Whether `''` is null, as in Oracle. */
  emptyStringIsNull: boolean;
  /** Compares text for `=`, `<`, `ORDER BY`, `GROUP BY`, `DISTINCT`, and unique keys. */
  compareText: (left: string, right: string) => number;
  /** A key that is equal for texts that {@link compareText} finds equal, for grouping and unique keys. */
  textKey: (text: string) => string;
  /** Whether `LIKE` ignores the case of letters. */
  caseInsensitiveLike: boolean;
  /** Whether `ORDER BY ... ASC` puts nulls first when the term does not say `NULLS FIRST` or `NULLS LAST`. */
  nullsFirstWhenAscending: boolean;
  /** Whether dividing two integers truncates (`7 / 2 = 3`) or gives the exact quotient (`3.5`). */
  integerDivision: 'truncate' | 'exact';
  /** Whether dividing by zero is an error or gives null. */
  divisionByZero: 'error' | 'null';
  /** What `a || b` gives. */
  concatenate: (left: SqlValue, right: SqlValue) => SqlValue;
  /** What `+` and `-` give when the type of an operand is a date or a timestamp. */
  dateArithmetic: DateArithmetic;
  /** The functions a query may call, by upper-case name. */
  functions: SqlFunctions;
  /** The type that a column or `CAST` of a type name has, or `undefined` for a type the database lacks. */
  columnType: (type: TypeName | undefined) => SqlType | undefined;
  /** Whether a statement that defines tables or views first commits the open transaction, as in MySQL and Oracle. */
  ddlCommitsTransaction: boolean;
  /**
   * Whether a statement outside `BEGIN` commits at once. Without autocommit, as in the standard and Oracle, every
   * statement since the last `COMMIT` belongs to an open transaction that `ROLLBACK` undoes.
   */
  autocommit: boolean;
  /** The value that a cell of a type shows in the result, such as `1` for `TRUE` in MySQL. */
  presentValue: (value: SqlValue) => SqlValue;
}

export const standardDialect = (grammar: SqlGrammar): SqlDialect => ({
  grammar,
  syntax: { statements: {}, expressions: {}, tableSources: {}, queryClauses: {} },
  semantics: {
    // The standard folds unquoted names to upper case.
    identifierName: (identifier) => (identifier.quoted ? identifier.text : identifier.text.toUpperCase()),
    identifierKey: (name) => name,
    expressionColumnName: (_expression, sourceText) => sourceText,
    emptyStringIsNull: false,
    compareText: (left, right) => (left < right ? -1 : left > right ? 1 : 0),
    textKey: (text) => text,
    caseInsensitiveLike: false,
    nullsFirstWhenAscending: false,
    integerDivision: 'truncate',
    divisionByZero: 'error',
    concatenate: (left, right) => (left === null || right === null ? null : textOf(left) + textOf(right)),
    dateArithmetic: standardDateArithmetic,
    functions: standardFunctions,
    columnType: standardColumnType,
    ddlCommitsTransaction: false,
    autocommit: false,
    presentValue: (value) => value,
  },
});

/** A dialect that differs from {@link standardDialect} in the given parts. */
export function defineDialect(
  grammar: SqlGrammar,
  overrides: { syntax?: Partial<SqlSyntax>; semantics?: Partial<SqlSemantics> }
): SqlDialect {
  const base = standardDialect(grammar);
  return {
    grammar,
    syntax: { ...base.syntax, ...overrides.syntax },
    semantics: { ...base.semantics, ...overrides.semantics },
  };
}
