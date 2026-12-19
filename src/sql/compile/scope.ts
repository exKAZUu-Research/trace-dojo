import type { ExecutionBudget } from '../../interpreter/limits';
import type { Identifier, ObjectName, Query } from '../ast';
import type { SqlDialect, SqlSemantics } from '../dialect';
import { SqlRuntimeError } from '../errors';
import type { FunctionContext } from '../functions';
import type { Database, Row } from '../storage';
import type { SqlType } from '../types';
import type { SqlValue } from '../values';
import type { ClauseTable } from './clauseTrace';

/** What compiled closures read while a run executes them. */
export interface RunContext {
  readonly database: Database;
  readonly dialect: SqlDialect;
  readonly semantics: SqlSemantics;
  readonly budget: ExecutionBudget;
  readonly functions: FunctionContext;
  /** The source of the statement being compiled, whose spans name result columns. */
  readonly source: string;
  /** Where a query statement records the tables of its SELECT's clauses, when the run traces it. */
  readonly clauseTrace?: ClauseTable[];
  /**
   * The kind of the column of each scalar subquery of the statement, which `staticKind` would otherwise compile again
   * at every level of nested subqueries, taking time exponential in their depth.
   */
  readonly subqueryKinds: WeakMap<Query, SqlType['kind'] | undefined>;
  /** The keys of the views whose queries are being compiled, so that a view reading itself is rejected. */
  readonly expandingViews?: ReadonlySet<string>;
}

/** The row an expression reads, with the rows of the queries around it for correlated subqueries. */
export interface Frame {
  readonly row: Row;
  readonly outer: Frame | undefined;
  /** The rows of the group that `row` stands for, after `GROUP BY` or an aggregate. */
  readonly group?: readonly Row[];
  /** The values of the query's window function calls for this row. */
  windows?: SqlValue[];
}

export type Evaluate = (frame: Frame) => SqlValue;

/** A query's result: named columns and rows. */
export interface Relation {
  readonly columns: readonly ResultColumn[];
  readonly rows: readonly Row[];
}

export interface ResultColumn {
  /** The name a database shows. */
  name: string;
  key: string;
  /** The kind of the column's type, when the query fixes it, which arithmetic on dates depends on. */
  kind?: SqlType['kind'];
  /** The declared type of the table column that the column reads as it is, which a table made from the query copies. */
  type?: SqlType;
}

/** A column that a name in an expression may refer to. */
export interface ScopeColumn extends ResultColumn {
  /** The key of the table or alias that qualifies it, if any. */
  table: string | undefined;
  /**
   * Which references find it: a column that `USING` merges is found unqualified as the merged column and qualified as
   * each side's own.
   */
  access: 'any' | 'qualified' | 'unqualified';
  /** The table whose rows give the column, shared by the columns of one table in a `FROM` clause. */
  origin?: TableOrigin;
}

/** A table in a `FROM` clause, whose primary key decides which columns grouping by it fixes. */
export interface TableOrigin {
  /** The keys of the primary key's columns, empty when the table has none. */
  readonly primaryKey: readonly string[];
}

/** A named query of `WITH` that later parts of the query refer to like a table. */
export interface CommonTable {
  columns: ResultColumn[];
  evaluate: (outer: Frame | undefined) => Relation;
}

export interface ResolvedColumn {
  /** How many scopes out the column lies: 0 for the query's own `FROM`. */
  depth: number;
  index: number;
}

/** The columns a query's expressions see, inside the scopes of the queries around it. */
export class Scope {
  /** Whether an expression here referred to a column of an outer query, which makes the query correlated. */
  correlated = false;

  constructor(
    readonly columns: readonly ScopeColumn[],
    readonly parent: Scope | undefined,
    readonly commonTables: ReadonlyMap<string, CommonTable> = parent?.commonTables ?? new Map()
  ) {}

  resolve(semantics: SqlSemantics, table: ObjectName | undefined, name: Identifier): ResolvedColumn {
    const resolved = this.find(semantics, table, name);
    if (resolved) return resolved;
    const qualified = table ? `${table.parts.map((part) => part.text).join('.')}.` : '';
    throw new SqlRuntimeError(`列「${qualified}${name.text}」がありません。`, name);
  }

  /** The column a name refers to, or `undefined` when no scope has one. */
  find(semantics: SqlSemantics, table: ObjectName | undefined, name: Identifier): ResolvedColumn | undefined {
    const key = semantics.identifierKey(semantics.identifierName(name));
    const tableKey = table ? keyOf(semantics, table.parts.at(-1) as Identifier) : undefined;
    const chain = scopeChain(this);
    for (const [depth, scope] of chain.entries()) {
      const matches: number[] = [];
      for (const [index, column] of scope.columns.entries()) {
        if (column.key === key && isVisible(column, tableKey)) matches.push(index);
      }
      if (matches.length > 1) {
        throw new SqlRuntimeError(`列「${name.text}」がどの表の列か決まりません。表の名前を付けてください。`, name);
      }
      if (matches.length === 1) {
        for (const inner of chain.slice(0, depth)) inner.correlated = true;
        return { depth, index: matches[0] };
      }
    }
    return undefined;
  }
}

/** The column that {@link Scope.resolve} found from `scope`. */
export function resolvedColumn(scope: Scope, { depth, index }: ResolvedColumn): ScopeColumn | undefined {
  return scopeChain(scope)[depth]?.columns[index];
}

function scopeChain(innermost: Scope): Scope[] {
  const chain: Scope[] = [];
  for (let scope: Scope | undefined = innermost; scope; scope = scope.parent) chain.push(scope);
  return chain;
}

/** Whether a column can be named with the table name `tableKey`, or without one when it is undefined. */
export function isVisible(column: ScopeColumn, tableKey: string | undefined): boolean {
  return tableKey === undefined
    ? column.access !== 'qualified'
    : column.table === tableKey && column.access !== 'unqualified';
}

export function keyOf(semantics: SqlSemantics, identifier: Identifier): string {
  return semantics.identifierKey(semantics.identifierName(identifier));
}

export function nameOf(semantics: SqlSemantics, identifier: Identifier): string {
  return semantics.identifierName(identifier);
}

/** Reads a column `depth` scopes out. */
export function columnReader({ depth, index }: ResolvedColumn): Evaluate {
  if (depth === 0) return (frame) => frame.row[index];
  return (frame) => {
    let target: Frame | undefined = frame;
    for (let step = 0; step < depth; step++) target = target?.outer;
    if (!target) throw new Error('A correlated column outlived its query');
    return target.row[index];
  };
}
