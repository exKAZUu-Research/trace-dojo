// oxlint-disable unicorn/no-null -- SQL NULL is represented as null, apart from undefined for an absent value.
import type {
  ColumnDefinition,
  Expression,
  Identifier,
  Query,
  SelectBody,
  Statement,
  TableSource,
  TypeName,
} from './ast';
import type { SyntaxConverter, SyntaxNode } from './convert/converter';
import { type DateArithmetic, standardDateArithmetic } from './dates';
import { standardFunctions } from './functions';
import type { SqlFunctions } from './functions';
import type { AutoIncrement } from './storage';
import { type SqlType, standardColumnType, type TypedOperand } from './types';
import {
  type ArithmeticOperator,
  exactQuotient,
  type SqlDecimal,
  type SqlNumber,
  type SqlValue,
  textOf,
} from './values';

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
   * recognized the node; a clause they do not recognize goes to the common converter.
   */
  queryClauses: Readonly<Record<string, (node: SyntaxNode, query: Query, converter: SyntaxConverter) => boolean>>;
  /**
   * Clauses of a `SELECT` after its select list, such as Oracle's `CONNECT BY`, which update the select in place and
   * return whether they recognized the node; a clause they do not recognize goes to the common converter.
   */
  selectClauses: Readonly<
    Record<string, (node: SyntaxNode, select: SelectBody, converter: SyntaxConverter) => boolean>
  >;
  /**
   * Reads the options after a table's columns, such as MySQL's `ENGINE=InnoDB`, throwing for one that changes what the
   * table does; without it, any option is rejected.
   */
  tableOptions?: (node: SyntaxNode, converter: SyntaxConverter) => void;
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
  /** The name of a result column that names a column, given the name as written and the name the column has. */
  columnResultName?: (written: Identifier, defined: string) => string;
  /**
   * Whether a name that names no column is one the dialect rejects as unsupported, such as SQLite's `rowid`, instead
   * of reporting a missing column. A table's own column of the name is found first.
   */
  unsupportedColumnName?: (name: Identifier) => boolean;
  /** Whether a double-quoted name that names no column is text, as in SQLite, instead of an error. */
  quotedUnknownNameIsText: boolean;
  /** Whether `WHERE` may name an expression of the select list by its alias, when no column has the name. */
  aliasesInWhere: boolean;
  /** Whether `HAVING` may name an expression of the select list by its alias, when no column has the name. */
  aliasesInHaving: boolean;
  /**
   * Which columns outside `GROUP BY` and aggregates a grouped query may name: none; those of a table whose primary key
   * it groups by, as the standard allows; or any, which takes the value of the first row holding the value of the one
   * `MIN` or `MAX` that the select list, `HAVING` and `ORDER BY` call, or of the group's first row without one, as
   * SQLite does. Beside two or more, whose row SQLite leaves unspecified, a column outside `GROUP BY` is rejected.
   */
  ungroupedColumns: 'none' | 'primaryKey' | 'any';
  /** Whether a whole number in `GROUP BY` names an item of the select list by its position. */
  groupByPosition: boolean;
  /**
   * Whether an aggregate with `DISTINCT` and no `ORDER BY` takes its values in ascending order, nulls last, as PostgreSQL
   * and MySQL sort them to drop duplicates; otherwise in the order its rows come, as SQLite does.
   */
  sortsDistinctAggregates?: boolean;
  /**
   * What `ORDER BY` under `SELECT DISTINCT` may sort by: only what the select list outputs, as the standard says, or
   * any expression, as SQLite allows.
   */
  distinctOrderBy: 'selected' | 'any';
  /** Whether `*` over a `USING` or `NATURAL` join puts the merged columns first, as the standard does. */
  usingColumnsFirst: boolean;
  /** What a scalar subquery that returns several rows gives: an error, or its first row. */
  scalarSubqueryRows: 'error' | 'first';
  /** Compares text for `=`, `<`, `ORDER BY`, `GROUP BY`, `DISTINCT`, and unique keys. */
  compareText: (left: string, right: string) => number;
  /**
   * Orders two values that are not null and differ in type, such as a number and text, or gives `undefined` to
   * convert text beside a number to a number, as the standard does.
   */
  compareMixed: (left: Exclude<SqlValue, null>, right: Exclude<SqlValue, null>) => number | undefined;
  /**
   * Converts the operands of a comparison by the kinds of type the query fixes for them before comparing, as SQLite
   * applies a column's affinity to the other operand.
   */
  comparisonOperands?: (left: TypedOperand, right: TypedOperand) => readonly [SqlValue, SqlValue];
  /**
   * The kind of a literal written without a type, as MySQL types `'x'` as text and `1` as an integer; by default none,
   * so that the literal's context decides it, as in PostgreSQL.
   */
  literalKind?: (value: SqlValue) => SqlType['kind'] | undefined;
  /** A key that is equal for texts that {@link compareText} finds equal, for grouping and unique keys. */
  textKey: (text: string) => string;
  /**
   * The text that `LIKE` reads of a value that is not text, such as a number, as MySQL shows a quotient to its scale;
   * by default, the value's plain text.
   */
  valueText?: (value: Exclude<SqlValue, null>) => string;
  /** Whether `LIKE` ignores the case of letters. */
  caseInsensitiveLike: boolean;
  /**
   * The key by which `LIKE` matches each character of the text and the pattern, as MySQL's collation ignores accents;
   * by default, the character itself. `_` matches one character of the text, so a key is best one character long.
   */
  likeCharacterKey?: (character: string) => string;
  /** Whether `ORDER BY ... ASC` puts nulls first when the term does not say `NULLS FIRST` or `NULLS LAST`. */
  nullsFirstWhenAscending: boolean;
  /** Whether dividing two integers truncates (`7 / 2 = 3`) or gives the exact quotient (`3.5`). */
  integerDivision: 'truncate' | 'exact';
  /** The quotient of exact numbers, whose scale dialects pick differently. */
  exactQuotient: (dividend: SqlDecimal, divisor: SqlDecimal) => SqlDecimal;
  /**
   * Adjusts the result of `+`, `-`, `*` or `/` on numbers, as MySQL gives a product of decimals the sum of their scales.
   * Negation `-x` comes here as `0 - x`.
   */
  arithmeticResult?: (operator: ArithmeticOperator, left: SqlNumber, right: SqlNumber, result: SqlNumber) => SqlNumber;
  /**
   * Reads text where arithmetic or a condition needs a number, as MySQL reads the number text starts with; by default,
   * text that is no number is an error, and text is no condition.
   */
  textToNumber?: (text: string) => SqlNumber;
  /** Whether arithmetic reads truth values as the integers 1 and 0, as MySQL does, instead of rejecting them. */
  truthValuesAreNumbers: boolean;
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
  /** The type that `CAST` converts to, where it converts otherwise than a column of the type stores a value. */
  castType?: (type: TypeName) => SqlType | undefined;
  /**
   * The type of a column of a table made from a query, by the kind of the query's column, where the database gives
   * another than the standard type name of the kind, as Oracle gives an unconstrained NUMBER for every number.
   */
  queryColumnType?: (kind: SqlType['kind']) => SqlType | undefined;
  /**
   * How a column numbers the rows that give it no value, or `undefined` for a column that does not, such as one
   * without an auto-increment constraint. `primaryKey` tells whether the column alone is the table's primary key, by
   * its own constraint or the table's, as SQLite numbers an `INTEGER` column that is.
   */
  autoIncrement: (column: ColumnDefinition, primaryKey: boolean) => AutoIncrement | undefined;
  /** Whether a common table may refer to itself only after `WITH RECURSIVE`; SQLite and Oracle need no keyword. */
  recursionNeedsKeyword: boolean;
  /** Whether primary key columns accept null, as SQLite's do. */
  primaryKeyAllowsNull: boolean;
  /**
   * What an `INSERT` without a column list does with values fewer than the table's columns: reject them, or fill the
   * remaining columns with their defaults, as PostgreSQL does.
   */
  missingInsertValues: 'error' | 'default';
  /** Which foreign keys are enforced: all, those of table constraints (not `REFERENCES` on a column), or none. */
  foreignKeys: 'all' | 'tableConstraints' | 'none';
  /** When unique keys are checked: once after a statement, as the standard says, or after each row it changes. */
  uniqueCheck: 'statement' | 'row';
  /**
   * Whether an `UPDATE`'s assignment reads the values that the assignments before it set, as MySQL's do, or the row as
   * it was, as the standard says.
   */
  sequentialAssignments: boolean;
  /** Whether a statement that defines tables or views first commits the open transaction, as in MySQL and Oracle. */
  ddlCommitsTransaction: boolean;
  /**
   * Whether a statement outside `BEGIN` commits at once. Without autocommit, as in the standard and Oracle, every
   * statement since the last `COMMIT` belongs to an open transaction that `ROLLBACK` undoes.
   */
  autocommit: boolean;
  /** What `COMMIT` and `ROLLBACK` do under autocommit when no transaction is open: nothing, or an error. */
  endOutsideTransaction: 'ignore' | 'error';
  /** The value that a cell of a type shows in the result, such as `1` for `TRUE` in MySQL. */
  presentValue: (value: SqlValue) => SqlValue;
}

export const standardDialect = (grammar: SqlGrammar): SqlDialect => ({
  grammar,
  syntax: { statements: {}, expressions: {}, tableSources: {}, queryClauses: {}, selectClauses: {} },
  semantics: {
    // The standard folds unquoted names to upper case.
    identifierName: (identifier) => (identifier.quoted ? identifier.text : identifier.text.toUpperCase()),
    identifierKey: (name) => name,
    expressionColumnName: (_expression, sourceText) => sourceText,
    quotedUnknownNameIsText: false,
    aliasesInWhere: false,
    aliasesInHaving: false,
    ungroupedColumns: 'primaryKey',
    groupByPosition: false,
    distinctOrderBy: 'selected',
    usingColumnsFirst: true,
    scalarSubqueryRows: 'error',
    emptyStringIsNull: false,
    compareText: (left, right) => (left < right ? -1 : left > right ? 1 : 0),
    compareMixed: () => {},
    textKey: (text) => text,
    caseInsensitiveLike: false,
    nullsFirstWhenAscending: false,
    integerDivision: 'truncate',
    exactQuotient,
    divisionByZero: 'error',
    truthValuesAreNumbers: false,
    concatenate: (left, right) => (left === null || right === null ? null : textOf(left) + textOf(right)),
    dateArithmetic: standardDateArithmetic,
    functions: standardFunctions,
    columnType: standardColumnType,
    // The standard's identity column counts on from the last number it gave, whatever rows were written.
    autoIncrement: (column) =>
      column.constraints.some((constraint) => constraint.kind === 'autoIncrement')
        ? { next: 'sequence', numbers: () => false }
        : undefined,
    recursionNeedsKeyword: true,
    primaryKeyAllowsNull: false,
    missingInsertValues: 'error',
    foreignKeys: 'all',
    uniqueCheck: 'statement',
    sequentialAssignments: false,
    ddlCommitsTransaction: false,
    autocommit: false,
    endOutsideTransaction: 'ignore',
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
