import type { SqlValue } from './values';

// The syntax tree that every grammar of `@willbooster/tree-sitter-sql` converts into. It keeps no grammar's node
// shapes, so that the compiler sees one tree whichever dialect wrote it.

/** Where a construct starts and ends in the source, as offsets in UTF-16 code units. */
export interface Span {
  start: number;
  end: number;
}

/** A name as written: `quoted` names keep their case, and the dialect decides what unquoted names mean. */
export interface Identifier extends Span {
  text: string;
  quoted: boolean;
}

/** A possibly qualified name of a table or view, such as `schema.table`, whose last part names the object. */
export interface ObjectName extends Span {
  parts: Identifier[];
}

export type Statement =
  | QueryStatement
  | InsertStatement
  | UpdateStatement
  | DeleteStatement
  | CreateTableStatement
  | CreateViewStatement
  | CreateIndexStatement
  | CreateSequenceStatement
  | DropStatement
  | AlterTableStatement
  | TransactionStatement
  | StatementGroup;

/**
 * Changes that run in order as one statement, which is how a dialect writes a statement that changes rows or a table in
 * several ways, such as Oracle's `MERGE` (an UPDATE and an INSERT), `INSERT ALL` (several INSERTs) and
 * `ALTER TABLE t ADD (a ..., b ...)` (one ALTER TABLE per column).
 */
export interface StatementGroup extends Span {
  kind: 'group';
  statements: (InsertStatement | UpdateStatement | DeleteStatement | AlterTableStatement)[];
}

export interface QueryStatement extends Span {
  kind: 'query';
  query: Query;
}

export interface InsertStatement extends Span {
  kind: 'insert';
  table: ObjectName;
  columns: Identifier[] | undefined;
  /** `undefined` for `DEFAULT VALUES`. */
  source: Query | undefined;
  /** What a row does that has the same unique key as a row of the table, instead of failing the statement. */
  conflict?: ConflictAction;
  /** The `RETURNING` list, which makes the statement return the rows it added or, on a conflict, changed. */
  returning?: SelectItem[];
}

/**
 * - `ignore`: the row is not added, as `INSERT OR IGNORE`, `INSERT IGNORE` and `ON CONFLICT DO NOTHING` say.
 * - `replace`: the rows it conflicts with are removed first, as `INSERT OR REPLACE` and `REPLACE INTO` say.
 * - `update`: the row it conflicts with is changed, as `ON CONFLICT DO UPDATE` and `ON DUPLICATE KEY UPDATE` say. Its
 *   expressions read the row that would have been added as the table `excluded`.
 *
 * `target` names the columns of the unique key whose conflicts the action handles; `undefined` handles every key.
 */
export type ConflictAction =
  | { kind: 'ignore'; target: Identifier[] | undefined }
  | { kind: 'replace' }
  | { kind: 'update'; target: Identifier[] | undefined; assignments: Assignment[]; where: Expression | undefined };

export interface UpdateStatement extends Span {
  kind: 'update';
  table: ObjectName;
  alias: Identifier | undefined;
  assignments: Assignment[];
  where: Expression | undefined;
  /** The `RETURNING` list, which makes the statement return the rows it changed, as they are after the change. */
  returning?: SelectItem[];
  /** The order to change rows in and the most rows to change, as MySQL's `ORDER BY ... LIMIT n` says. */
  orderBy?: OrderingTerm[];
  limit?: Expression;
}

export interface Assignment extends Span {
  column: Identifier;
  /** `undefined` for `DEFAULT`. */
  value: Expression | undefined;
}

export interface DeleteStatement extends Span {
  kind: 'delete';
  table: ObjectName;
  alias: Identifier | undefined;
  where: Expression | undefined;
  /** The `RETURNING` list, which makes the statement return the rows it removed. */
  returning?: SelectItem[];
  /** The order to remove rows in and the most rows to remove, as MySQL's `ORDER BY ... LIMIT n` says. */
  orderBy?: OrderingTerm[];
  limit?: Expression;
}

export interface CreateTableStatement extends Span {
  kind: 'createTable';
  name: ObjectName;
  ifNotExists: boolean;
  columns: ColumnDefinition[];
  constraints: TableConstraint[];
  /** The query of `CREATE TABLE ... AS SELECT`, which then has no column definitions. */
  query: Query | undefined;
}

export interface ColumnDefinition extends Span {
  name: Identifier;
  type: TypeName | undefined;
  constraints: ColumnConstraint[];
}

export interface TypeName extends Span {
  /** The words of the name in upper case, such as `DOUBLE PRECISION`. */
  name: string;
  arguments: number[];
}

export type ColumnConstraint =
  | { kind: 'notNull'; name: Identifier | undefined; span: Span }
  | { kind: 'null'; name: Identifier | undefined; span: Span }
  | { kind: 'primaryKey'; name: Identifier | undefined; span: Span }
  | { kind: 'unique'; name: Identifier | undefined; span: Span }
  | { kind: 'default'; name: Identifier | undefined; span: Span; value: Expression }
  /** A column that numbers the rows that give it no value, such as `AUTO_INCREMENT` and `GENERATED AS IDENTITY`. */
  | { kind: 'autoIncrement'; name: Identifier | undefined; span: Span }
  | { kind: 'check'; name: Identifier | undefined; span: Span; condition: Expression }
  | { kind: 'references'; name: Identifier | undefined; span: Span; references: ForeignKeyTarget };

export type TableConstraint =
  | { kind: 'primaryKey'; name: Identifier | undefined; span: Span; columns: Identifier[] }
  | { kind: 'unique'; name: Identifier | undefined; span: Span; columns: Identifier[] }
  | { kind: 'check'; name: Identifier | undefined; span: Span; condition: Expression }
  | {
      kind: 'foreignKey';
      name: Identifier | undefined;
      span: Span;
      columns: Identifier[];
      references: ForeignKeyTarget;
    };

export type ReferentialAction = 'noAction' | 'restrict' | 'cascade' | 'setNull' | 'setDefault';

export interface ForeignKeyTarget {
  table: ObjectName;
  /** `undefined` refers to the primary key of the table. */
  columns: Identifier[] | undefined;
  onDelete: ReferentialAction;
  onUpdate: ReferentialAction;
}

export interface CreateViewStatement extends Span {
  kind: 'createView';
  name: ObjectName;
  orReplace: boolean;
  columns: Identifier[] | undefined;
  query: Query;
}

export interface CreateIndexStatement extends Span {
  kind: 'createIndex';
  name: ObjectName;
  table: ObjectName;
  unique: boolean;
  columns: Identifier[];
}

/** A sequence that numbers rows on request, through functions such as Oracle's `NEXTVAL` that a dialect provides. */
export interface CreateSequenceStatement extends Span {
  kind: 'createSequence';
  name: ObjectName;
  /** The first number it gives, 1 when left out. */
  first: bigint | undefined;
  /** What each number adds to the last, 1 when left out. */
  increment: bigint | undefined;
}

export interface DropStatement extends Span {
  kind: 'drop';
  objectKind: 'table' | 'view' | 'index' | 'sequence';
  names: ObjectName[];
  ifExists: boolean;
}

export type AlterTableAction =
  | { kind: 'addColumn'; column: ColumnDefinition }
  | { kind: 'dropColumn'; column: Identifier }
  | { kind: 'renameColumn'; from: Identifier; to: Identifier }
  | { kind: 'renameTable'; to: ObjectName }
  | { kind: 'addConstraint'; constraint: TableConstraint };

export interface AlterTableStatement extends Span {
  kind: 'alterTable';
  table: ObjectName;
  action: AlterTableAction;
}

export type TransactionStatement = Span &
  (
    | { kind: 'begin' }
    | { kind: 'commit' }
    | { kind: 'rollback'; savepoint: Identifier | undefined }
    | { kind: 'savepoint'; name: Identifier }
    | { kind: 'releaseSavepoint'; name: Identifier }
  );

/** A query with the clauses that apply to its whole result. */
export interface Query extends Span {
  with: CommonTableExpression[];
  body: QueryBody;
  orderBy: OrderingTerm[];
  /** The rows to skip, from `OFFSET` and its dialects' spellings. */
  offset: Expression | undefined;
  /** The most rows to return, from `FETCH FIRST` and its dialects' spellings. */
  limit: Expression | undefined;
  /** Whether the limit also returns the rows that tie with the last one in `ORDER BY`, as `WITH TIES` says. */
  withTies?: boolean;
}

export interface CommonTableExpression extends Span {
  name: Identifier;
  columns: Identifier[] | undefined;
  query: Query;
  /** Whether `WITH RECURSIVE` introduced it. */
  recursive: boolean;
}

export type QueryBody = SelectBody | SetOperation | ValuesBody | NestedQuery;

export interface SelectBody extends Span {
  kind: 'select';
  distinct: boolean;
  items: SelectItem[];
  from: TableSource[];
  where: Expression | undefined;
  groupBy: Expression[];
  having: Expression | undefined;
  windows: NamedWindow[];
}

export interface SetOperation extends Span {
  kind: 'setOperation';
  operator: 'union' | 'intersect' | 'except';
  all: boolean;
  left: QueryBody;
  right: QueryBody;
}

export interface ValuesBody extends Span {
  kind: 'values';
  rows: (Expression | undefined)[][];
}

/** A parenthesized query used as an operand of a set operation, which keeps its own ordering and limits. */
export interface NestedQuery extends Span {
  kind: 'nested';
  query: Query;
}

export type SelectItem =
  | (Span & {
      kind: 'all';
      table: ObjectName | undefined;
      /** Columns that the expansion leaves out, which a dialect's rewrite adds to a table for its own use. */
      except?: Identifier[];
    })
  | (Span & { kind: 'expression'; expression: Expression; alias: Identifier | undefined });

export type TableSource = TableReference | DerivedTable | Join;

export interface TableReference extends Span {
  kind: 'table';
  name: ObjectName;
  alias: Identifier | undefined;
}

export interface DerivedTable extends Span {
  kind: 'derived';
  query: Query;
  alias: Identifier | undefined;
  columns: Identifier[] | undefined;
}

export type JoinType = 'inner' | 'left' | 'right' | 'full' | 'cross';

export interface Join extends Span {
  kind: 'join';
  type: JoinType;
  natural: boolean;
  left: TableSource;
  right: TableSource;
  on: Expression | undefined;
  using: Identifier[] | undefined;
}

export interface OrderingTerm extends Span {
  expression: Expression;
  descending: boolean;
  /** `undefined` leaves the position of nulls to the dialect. */
  nullsFirst: boolean | undefined;
}

export interface NamedWindow extends Span {
  name: Identifier;
  window: WindowSpecification;
}

export interface WindowSpecification extends Span {
  base: Identifier | undefined;
  partitionBy: Expression[];
  orderBy: OrderingTerm[];
  frame: WindowFrame | undefined;
}

export interface WindowFrame {
  units: 'rows' | 'range' | 'groups';
  start: FrameBound;
  end: FrameBound;
}

export type FrameBound =
  | { kind: 'unboundedPreceding' }
  | { kind: 'preceding'; offset: Expression }
  | { kind: 'currentRow' }
  | { kind: 'following'; offset: Expression }
  | { kind: 'unboundedFollowing' };

export type Expression =
  | LiteralExpression
  | ColumnExpression
  | UnaryExpression
  | BinaryExpression
  | IsExpression
  | BetweenExpression
  | InListExpression
  | InQueryExpression
  | LikeExpression
  | ExistsExpression
  | SubqueryExpression
  | QuantifiedExpression
  | CaseExpression
  | CastExpression
  | FunctionCall
  | RowExpression;

export interface LiteralExpression extends Span {
  kind: 'literal';
  value: SqlValue;
  /** `DATE '...'` and the like, whose text the type names converts. */
  type?: TypeName;
}

export interface ColumnExpression extends Span {
  kind: 'column';
  table: ObjectName | undefined;
  name: Identifier;
}

export interface UnaryExpression extends Span {
  kind: 'unary';
  operator: '-' | '+' | 'not';
  operand: Expression;
}

export type BinaryOperator = '+' | '-' | '*' | '/' | '%' | '||' | '=' | '<>' | '<' | '<=' | '>' | '>=' | 'and' | 'or';

export interface BinaryExpression extends Span {
  kind: 'binary';
  operator: BinaryOperator;
  left: Expression;
  right: Expression;
}

/** `IS [NOT] NULL`, `IS [NOT] TRUE`, `IS [NOT] FALSE`, `IS [NOT] UNKNOWN`, and `IS [NOT] DISTINCT FROM`. */
export interface IsExpression extends Span {
  kind: 'is';
  operand: Expression;
  not: boolean;
  test: { kind: 'null' } | { kind: 'boolean'; value: boolean | null } | { kind: 'distinctFrom'; other: Expression };
}

export interface BetweenExpression extends Span {
  kind: 'between';
  operand: Expression;
  low: Expression;
  high: Expression;
  not: boolean;
}

export interface InListExpression extends Span {
  kind: 'inList';
  operand: Expression;
  list: Expression[];
  not: boolean;
}

export interface InQueryExpression extends Span {
  kind: 'inQuery';
  operand: Expression;
  query: Query;
  not: boolean;
}

export interface LikeExpression extends Span {
  kind: 'like';
  operand: Expression;
  pattern: Expression;
  escape: Expression | undefined;
  not: boolean;
}

export interface ExistsExpression extends Span {
  kind: 'exists';
  query: Query;
}

export interface SubqueryExpression extends Span {
  kind: 'subquery';
  query: Query;
}

export interface QuantifiedExpression extends Span {
  kind: 'quantified';
  operator: '=' | '<>' | '<' | '<=' | '>' | '>=';
  quantifier: 'any' | 'all';
  operand: Expression;
  query: Query;
}

export interface CaseExpression extends Span {
  kind: 'case';
  operand: Expression | undefined;
  branches: { when: Expression; result: Expression }[];
  else: Expression | undefined;
}

export interface CastExpression extends Span {
  kind: 'cast';
  operand: Expression;
  type: TypeName;
}

export interface FunctionCall extends Span {
  kind: 'function';
  /** The name in upper case. */
  name: string;
  nameSpan: Span;
  arguments: Expression[];
  /** `COUNT(*)`. */
  star: boolean;
  distinct: boolean;
  /** The order in which an aggregate takes its rows, as `STRING_AGG(x, ',' ORDER BY x)` writes it. */
  orderBy?: OrderingTerm[];
  filter: Expression | undefined;
  over: WindowSpecification | undefined;
}

/** A parenthesized list of values, as `(a, b) = (1, 2)` and `IN ((1, 2))` compare. */
export interface RowExpression extends Span {
  kind: 'row';
  items: Expression[];
}
