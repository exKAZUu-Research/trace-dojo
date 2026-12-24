// oxlint-disable unicorn/no-null -- SQL NULL is represented as null, apart from undefined for an absent value.
// code-gauge-allow-file fileNcss -- Statements share the table lookup and the row checks.
import type {
  AlterTableStatement,
  ColumnDefinition,
  ConflictAction,
  CreateIndexStatement,
  CreateSequenceStatement,
  CreateTableStatement,
  CreateViewStatement,
  DeleteStatement,
  DropStatement,
  Identifier,
  InsertStatement,
  ObjectName,
  Query,
  Statement,
  StatementGroup,
  TableConstraint,
  UpdateStatement,
} from '../ast';
import { SqlRuntimeError, unsupported } from '../errors';
import type { ColumnSchema, ForeignKey, KeyConstraint, Row, Table, TableSchema } from '../storage';
import type { SqlType } from '../types';
import type { SqlValue } from '../values';
import type { ClauseTable } from './clauseTrace';
import { truthOf } from './conditions';
import { checkNotNull, checkRowKeys, conflictingRows, enforceConstraints, type Modification } from './constraints';
import {
  compareKeys,
  compileExpression,
  compileOrdering,
  type ExpressionContext,
  rejectUnsupportedColumn,
} from './expressions';
import { compileQuery, selectList, viewRun } from './queries';
import { type Evaluate, keyOf, nameOf, type Relation, type RunContext, Scope } from './scope';

/** What a statement that returns rows gave. */
export interface QueryResult extends Relation {
  /** Whether the query's `ORDER BY` fixes the order of its rows. */
  ordered: boolean;
  /** The tables that the clauses of the query's SELECT left, when the run traces it. */
  clauses?: ClauseTable[];
}

/** Runs one statement against the run's database, returning the rows of a query. */
// code-gauge-allow functionNcss -- The dispatch, one case per statement kind.
export function executeStatement(statement: Statement, run: RunContext): QueryResult | undefined {
  switch (statement.kind) {
    case 'query': {
      const { clauseTrace } = run;
      const relation = compileQuery(statement.query, undefined, run, undefined, clauseTrace).evaluate(undefined);
      return { ...relation, ordered: isOrdered(statement.query), clauses: clauseTrace };
    }
    case 'insert': {
      const returning = returningOf(statement, undefined, run);
      // The statement runs whether or not it returns its rows.
      const rows = insert(statement, run);
      return returning?.(rows);
    }
    case 'update': {
      const returning = returningOf(statement, statement.alias, run);
      // The statement runs whether or not it returns its rows.
      const rows = update(statement, run);
      return returning?.(rows);
    }
    case 'delete': {
      const returning = returningOf(statement, statement.alias, run);
      // The statement runs whether or not it returns its rows.
      const rows = remove(statement, run);
      return returning?.(rows);
    }
    case 'group': {
      executeGroup(statement, run);
      break;
    }
    case 'createTable':
    case 'createView':
    case 'createIndex':
    case 'createSequence':
    case 'drop':
    case 'alterTable': {
      // Some databases end the open transaction before and after a statement that defines objects.
      if (run.semantics.ddlCommitsTransaction) run.database.commit();
      define(statement, run);
      if (run.semantics.ddlCommitsTransaction) run.database.commit();
      break;
    }
    case 'begin': {
      run.database.begin();
      break;
    }
    case 'commit': {
      assertTransaction(run);
      run.database.commit();
      break;
    }
    case 'rollback': {
      if (!statement.savepoint) assertTransaction(run);
      if (statement.savepoint) {
        run.database.rollbackTo(keyOf(run.semantics, statement.savepoint), statement.savepoint.text);
      } else run.database.rollback();
      break;
    }
    case 'savepoint': {
      run.database.savepoint(keyOf(run.semantics, statement.name));
      break;
    }
    case 'releaseSavepoint': {
      run.database.release(keyOf(run.semantics, statement.name), statement.name.text);
      break;
    }
  }
  return undefined;
}

/** Whether the query's `ORDER BY`, or that of the parenthesized query it consists of, fixes the order of its rows. */
function isOrdered(query: Query): boolean {
  return query.orderBy.length > 0 || (query.body.kind === 'nested' && isOrdered(query.body.query));
}

function executeGroup(group: StatementGroup, run: RunContext): void {
  for (const part of group.statements) {
    if (part.kind !== 'alterTable' && part.returning) throw unsupported('RETURNING', part);
    executeStatement(part, run);
  }
}

/** Rejects ending a transaction that is not open, where autocommit applies and the dialect says so. */
function assertTransaction(run: RunContext): void {
  const { semantics, database } = run;
  if (semantics.autocommit && semantics.endOutsideTransaction === 'error' && !database.inExplicitTransaction) {
    throw new SqlRuntimeError('トランザクションが始まっていません。');
  }
}

function define(
  statement:
    | CreateTableStatement
    | CreateViewStatement
    | CreateIndexStatement
    | CreateSequenceStatement
    | DropStatement
    | AlterTableStatement,
  run: RunContext
): void {
  switch (statement.kind) {
    case 'createTable': {
      createTable(statement, run);
      break;
    }
    case 'createView': {
      createView(statement, run);
      break;
    }
    case 'createIndex': {
      createIndex(statement, run);
      break;
    }
    case 'createSequence': {
      createSequence(statement, run);
      break;
    }
    case 'drop': {
      drop(statement, run);
      break;
    }
    case 'alterTable': {
      alterTable(statement, run);
      break;
    }
  }
}

function objectKey(run: RunContext, name: ObjectName): string {
  return keyOf(run.semantics, name.parts.at(-1) as Identifier);
}

function objectText(name: ObjectName): string {
  return name.parts.map((part) => part.text).join('.');
}

function tableOf(run: RunContext, name: ObjectName): Table {
  const key = objectKey(run, name);
  const table = run.database.table(key);
  if (table) return table;
  if (run.database.view(key)) throw unsupported('ビューの行を変える文', name);
  throw new SqlRuntimeError(`表「${objectText(name)}」がありません。`, name);
}

function emptyContext(run: RunContext, clause: string): ExpressionContext {
  return { run, scope: new Scope([], undefined), grouping: undefined, aggregatesForbidden: clause, windows: undefined };
}

/** The scope of a statement that reads a table's rows, whose columns its name or alias qualifies. */
function tableContext(run: RunContext, table: Table, alias: Identifier | undefined, clause: string): ExpressionContext {
  const qualifier = alias ? keyOf(run.semantics, alias) : table.schema.key;
  const scope = new Scope(
    table.schema.columns.map((column) => ({
      name: column.name,
      key: column.key,
      kind: column.type?.kind,
      table: qualifier,
      access: 'any',
    })),
    undefined
  );
  return { run, scope, grouping: undefined, aggregatesForbidden: clause, windows: undefined };
}

function columnIndex(table: Table, run: RunContext, name: Identifier): number {
  const key = keyOf(run.semantics, name);
  const index = table.schema.columns.findIndex((column) => column.key === key);
  if (index === -1) {
    rejectUnsupportedColumn(name, run.semantics);
    throw new SqlRuntimeError(`表「${table.schema.name}」に列「${name.text}」がありません。`, name);
  }
  return index;
}

/** Converts a value to a column's type, as storing it does. */
function storedValue(run: RunContext, column: ColumnSchema, value: SqlValue): SqlValue {
  if (value === null || (value === '' && run.semantics.emptyStringIsNull)) return null;
  const converted = column.type ? column.type.coerce(value) : value;
  return converted === '' && run.semantics.emptyStringIsNull ? null : converted;
}

/** Evaluates a column's default, or null when it has none. */
function defaultOf(run: RunContext, column: ColumnSchema): Evaluate {
  if (!column.default) return () => null;
  return compileExpression(column.default, emptyContext(run, 'DEFAULT'));
}

/** Checks the NOT NULL and CHECK constraints of a row about to be stored. */
function rowChecker(run: RunContext, table: Table): (row: Row) => void {
  const context = tableContext(run, table, undefined, 'CHECK');
  const checks = table.schema.checks.map((check) => ({
    name: check.name,
    evaluate: compileExpression(check.condition, context),
  }));
  return (row) => {
    checkNotNull(table, [row]);
    for (const check of checks) {
      // A condition that is unknown passes, as the standard says.
      if (truthOf(check.evaluate({ row, outer: undefined }), run.semantics) === false) {
        throw new SqlRuntimeError(
          `表「${table.schema.name}」の検査制約（CHECK${check.name ? ` ${check.name}` : ''}）に反する行です。`
        );
      }
    }
  };
}

function replaceRows(run: RunContext, table: Table, rows: Row[], modification: Modification): void {
  run.database.setTable({ schema: table.schema, rows });
  enforceConstraints(run, table.schema.key, table.rows, modification);
}

/** Compiles a statement's `RETURNING` list, before the statement runs, into what makes its result of the rows. */
function returningOf(
  statement: InsertStatement | UpdateStatement | DeleteStatement,
  alias: Identifier | undefined,
  run: RunContext
): ((rows: readonly Row[]) => QueryResult) | undefined {
  if (!statement.returning) return undefined;
  const context = tableContext(run, tableOf(run, statement.table), alias, 'RETURNING');
  const { columns, values } = selectList(statement.returning, context.scope, context);
  return (rows) => ({
    columns,
    rows: rows.map((row) => values.map((value) => value({ row, outer: undefined }))),
    ordered: false,
  });
}

/** Adds an `INSERT`'s rows, returning them. */
function insert(statement: InsertStatement, run: RunContext): Row[] {
  const table = tableOf(run, statement.table);
  const { columns } = table.schema;
  const positions = statement.columns
    ? statement.columns.map((name) => columnIndex(table, run, name))
    : columns.map((_, index) => index);
  if (new Set(positions).size !== positions.length)
    throw new SqlRuntimeError('INSERT に同じ列が2回書かれています。', statement);
  const defaults = columns.map((column) => defaultOf(run, column));
  const sourceRows = insertSource(statement, positions.length, run);
  const check = rowChecker(run, table);
  const numbering = columns.findIndex((column) => column.autoIncrement);
  const settle = statement.conflict ? conflictSettler(statement.conflict, table, check, run) : appendRow;
  const rows = [...table.rows];
  const added: Row[] = [];
  let firstGenerated: bigint | undefined;
  for (const values of sourceRows) {
    run.budget.spend();
    const row = givenRow(values, positions, defaults);
    const generated =
      numbering === -1 ? undefined : numberRow(run, table.schema, rows, row, values[positions.indexOf(numbering)]);
    firstGenerated ??= generated;
    const stored = row.map((value, index) => storedValue(run, columns[index], value));
    if (numbering !== -1) noteNumber(run, table.schema, numbering, stored[numbering]);
    check(stored);
    const touched = settle(rows, stored);
    if (touched) added.push(touched);
  }
  replaceRows(run, table, rows, 'insert');
  if (firstGenerated !== undefined) run.database.noteGeneratedNumber(firstGenerated);
  return added;
}

/** Numbers a row that leaves its auto-increment column out, or writes a value the column numbers, returning the number. */
function numberRow(
  run: RunContext,
  schema: TableSchema,
  rows: readonly Row[],
  row: SqlValue[],
  given: SqlValue | typeof DEFAULT | undefined
): bigint | undefined {
  const index = schema.columns.findIndex((column) => column.autoIncrement);
  if (!numbers(schema.columns[index], given)) return undefined;
  const number = nextNumber(run, schema, rows, index);
  row[index] = number;
  return number;
}

/** A row of the values an `INSERT` gives its columns at `positions`, and of defaults for the other columns. */
function givenRow(
  values: readonly (SqlValue | typeof DEFAULT)[],
  positions: readonly number[],
  defaults: readonly Evaluate[]
): SqlValue[] {
  const row = defaults.map((evaluate) => evaluate({ row: [], outer: undefined }));
  for (const [position, index] of positions.entries()) {
    const value = values[position];
    if (value !== DEFAULT) row[index] = value;
  }
  return row;
}

function appendRow(rows: Row[], row: Row): Row {
  rows.push(row);
  return row;
}

/** Whether an auto-increment column numbers a row that gives it `value`, which is `undefined` when the row leaves it out. */
function numbers(column: ColumnSchema, value: SqlValue | typeof DEFAULT | undefined): boolean {
  return value === undefined || value === DEFAULT || column.autoIncrement?.numbers(value) === true;
}

/**
 * Compiles what adds a row to `rows` as an `INSERT`'s conflict clause says when the row shares a unique key with one of
 * them, returning the row the statement added or changed, if any.
 */
function conflictSettler(
  conflict: ConflictAction,
  table: Table,
  check: (row: Row) => void,
  run: RunContext
): (rows: Row[], row: Row) => Row | undefined {
  const target = conflict.kind === 'replace' ? undefined : conflict.target;
  const targetKeys = target && new Set(target.map((name) => keyOf(run.semantics, name)));
  const handles = (constraint: KeyConstraint): boolean =>
    !targetKeys ||
    (constraint.columns.length === targetKeys.size && constraint.columns.every((key) => targetKeys.has(key)));
  if (target && !table.schema.keys.some((constraint) => handles(constraint))) {
    throw new SqlRuntimeError('ON CONFLICT に書いた列には、主キーも一意性制約もありません。', target[0]);
  }
  const update = conflict.kind === 'update' ? conflictUpdate(conflict, table, check, run) : undefined;
  return (rows, row) => {
    const conflicts = conflictingRows(run, table.schema, rows, row).filter(({ constraint }) => handles(constraint));
    if (conflicts.length === 0) return appendRow(rows, row);
    if (update) return update(rows, conflicts[0].position, row);
    if (conflict.kind === 'ignore') return;
    const positions = [...new Set(conflicts.map(({ position }) => position))].toSorted((a, b) => b - a);
    for (const position of positions) rows.splice(position, 1);
    return appendRow(rows, row);
  };
}

/** Compiles the change of a row that a new row conflicts with, whose expressions read the new row as `excluded`. */
function conflictUpdate(
  conflict: Extract<ConflictAction, { kind: 'update' }>,
  table: Table,
  check: (row: Row) => void,
  run: RunContext
): (rows: Row[], position: number, proposed: Row) => Row | undefined {
  const { semantics } = run;
  const tableColumns = tableContext(run, table, undefined, 'ON CONFLICT').scope.columns;
  const excluded = semantics.identifierKey(nameOf(semantics, { text: 'excluded', quoted: false, start: 0, end: 0 }));
  const scope = new Scope(
    [...tableColumns, ...tableColumns.map((column) => ({ ...column, table: excluded, access: 'qualified' as const }))],
    undefined
  );
  const context: ExpressionContext = {
    run,
    scope,
    grouping: undefined,
    aggregatesForbidden: 'ON CONFLICT',
    windows: undefined,
  };
  const assignments = conflict.assignments.map((assignment) => {
    const index = columnIndex(table, run, assignment.column);
    const column = table.schema.columns[index];
    return {
      index,
      column,
      value: assignment.value ? compileExpression(assignment.value, context) : defaultOf(run, column),
    };
  });
  const where = conflict.where && compileExpression(conflict.where, context);
  return (rows, position, proposed) => {
    const existing = rows[position];
    const frame = { row: [...existing, ...proposed], outer: undefined };
    if (where && truthOf(where(frame), run.semantics) !== true) return;
    const updated = [...existing];
    for (const { index, column, value } of assignments) {
      const reading = run.semantics.sequentialAssignments
        ? { row: [...updated, ...proposed], outer: undefined }
        : frame;
      updated[index] = storedValue(run, column, value(reading));
    }
    check(updated);
    rows[position] = updated;
    return updated;
  };
}

/** The number an auto-increment column gives the next row that leaves it out. */
function nextNumber(run: RunContext, schema: TableSchema, rows: readonly Row[], index: number): bigint {
  const { autoIncrement } = schema.columns[index];
  if (autoIncrement?.next === 'afterCurrentLargest') {
    let largest = 0n;
    for (const row of rows) {
      const value = row[index];
      if (typeof value === 'bigint' && value > largest) largest = value;
    }
    return largest + 1n;
  }
  if (autoIncrement?.next === 'sequence' || autoIncrement?.next === 'afterLargestKept') {
    return run.database.nextCountedNumber(schema.key);
  }
  const next = (run.database.lastNumber(schema.key) ?? 0n) + 1n;
  run.database.setLastNumber(schema.key, next);
  return next;
}

/** Lets a written number move on the numbers that follow, where the column counts on from the largest one. */
function noteNumber(run: RunContext, schema: TableSchema, index: number, value: SqlValue): void {
  if (typeof value !== 'bigint') return;
  const next = schema.columns[index].autoIncrement?.next;
  if (next === 'afterLargestKept') {
    run.database.noteCountedNumber(schema.key, value);
  } else if (next === 'afterLargest') {
    const last = run.database.lastNumber(schema.key);
    if (last === undefined || value > last) run.database.setLastNumber(schema.key, value);
  }
}

const DEFAULT = Symbol('DEFAULT');

/** The rows an INSERT adds, whose `VALUES` may say `DEFAULT` for a column. */
function insertSource(statement: InsertStatement, width: number, run: RunContext): (SqlValue | typeof DEFAULT)[][] {
  const { source } = statement;
  if (!source) return [Array.from({ length: width }, () => DEFAULT)];
  if (
    source.body.kind === 'values' &&
    source.with.length === 0 &&
    source.orderBy.length === 0 &&
    !source.limit &&
    !source.offset
  ) {
    const context = emptyContext(run, 'VALUES');
    return source.body.rows.map((row) => {
      const missing = missingValues(row.length, width, statement, run);
      return [
        ...row.map((value) => (value ? compileExpression(value, context)({ row: [], outer: undefined }) : DEFAULT)),
        ...missing,
      ];
    });
  }
  const compiled = compileQuery(source, undefined, run);
  const missing = missingValues(compiled.columns.length, width, statement, run);
  return compiled.evaluate(undefined).rows.map((row) => [...row, ...missing]);
}

/** The defaults for the target columns that an INSERT's source rows of `length` values leave out, which only some dialects fill. */
function missingValues(length: number, width: number, statement: InsertStatement, run: RunContext): (typeof DEFAULT)[] {
  if (length === width) return [];
  if (length > width || statement.columns || run.semantics.missingInsertValues === 'error') {
    throw new SqlRuntimeError('INSERT の列の数と値の数が合いません。', statement.source ?? statement);
  }
  return Array.from({ length: width - length }, () => DEFAULT);
}

/** Changes an `UPDATE`'s rows, returning them as they are after the change. */
function update(statement: UpdateStatement, run: RunContext): Row[] {
  const table = tableOf(run, statement.table);
  const context = tableContext(run, table, statement.alias, 'UPDATE');
  const where = statement.where && compileExpression(statement.where, context);
  const assignments = statement.assignments.map((assignment) => {
    const index = columnIndex(table, run, assignment.column);
    const column = table.schema.columns[index];
    return {
      index,
      column,
      value: assignment.value ? compileExpression(assignment.value, context) : defaultOf(run, column),
    };
  });
  if (new Set(assignments.map(({ index }) => index)).size !== assignments.length) {
    throw new SqlRuntimeError('UPDATE で同じ列に2回代入しています。', statement);
  }
  const check = rowChecker(run, table);
  const checkEachRow = run.semantics.uniqueCheck === 'row';
  const { sequentialAssignments } = run.semantics;
  const rows = [...table.rows];
  const changed: Row[] = [];
  for (const position of targetPositions(statement, table, where, context)) {
    const row = table.rows[position];
    const frame = { row, outer: undefined };
    const updated = [...row];
    for (const { index, column, value } of assignments) {
      // The standard's assignments all read the row as it was; MySQL's read what the ones before them set.
      updated[index] = storedValue(
        run,
        column,
        value(sequentialAssignments ? { row: updated, outer: undefined } : frame)
      );
    }
    check(updated);
    rows[position] = updated;
    changed.push(updated);
    if (checkEachRow) checkRowKeys(run, table.schema, rows, position);
  }
  replaceRows(run, table, rows, 'update');
  return changed;
}

/** Removes a `DELETE`'s rows, returning them. */
function remove(statement: DeleteStatement, run: RunContext): Row[] {
  const table = tableOf(run, statement.table);
  const context = tableContext(run, table, statement.alias, 'DELETE');
  const where = statement.where && compileExpression(statement.where, context);
  const removing = new Set(targetPositions(statement, table, where, context));
  const kept = table.rows.filter((_, position) => !removing.has(position));
  replaceRows(run, table, kept, 'delete');
  return [...removing].map((position) => table.rows[position]);
}

/**
 * The positions of the rows that an `UPDATE` or `DELETE` changes: those its `WHERE` holds for, in the order of its
 * `ORDER BY` and at most as many as its `LIMIT`.
 */
function targetPositions(
  statement: UpdateStatement | DeleteStatement,
  table: Table,
  where: Evaluate | undefined,
  context: ExpressionContext
): number[] {
  const { run } = context;
  const positions = table.rows.flatMap((row, position) => {
    run.budget.spend();
    return !where || truthOf(where({ row, outer: undefined }), run.semantics) === true ? [position] : [];
  });
  if (statement.orderBy) {
    const orderings = compileOrdering(statement.orderBy, context);
    const keys = new Map(
      positions.map((position) => [
        position,
        orderings.map(({ evaluate }) => evaluate({ row: table.rows[position], outer: undefined })),
      ])
    );
    positions.sort((a, b) => compareKeys(keys.get(a) ?? [], keys.get(b) ?? [], orderings, run));
  }
  if (!statement.limit) return positions;
  const limit = compileExpression(statement.limit, emptyContext(run, 'LIMIT'))({ row: [], outer: undefined });
  if (typeof limit !== 'bigint' || limit < 0n)
    throw new SqlRuntimeError('LIMIT には 0 以上の整数を書いてください。', statement.limit);
  return positions.slice(0, Number(limit));
}

function assertNameFree(run: RunContext, key: string, name: ObjectName): void {
  if (run.database.table(key) || run.database.view(key) || run.database.sequence(key)) {
    throw new SqlRuntimeError(`「${objectText(name)}」という名前の表かビューかシーケンスがすでにあります。`, name);
  }
}

function createSequence(statement: CreateSequenceStatement, run: RunContext): void {
  const key = objectKey(run, statement.name);
  assertNameFree(run, key, statement.name);
  const increment = statement.increment ?? 1n;
  if (increment === 0n) throw new SqlRuntimeError('シーケンスの増分に 0 は使えません。', statement);
  const name = nameOf(run.semantics, statement.name.parts.at(-1) as Identifier);
  run.database.setSequence(key, { name, next: statement.first ?? 1n, increment, current: undefined });
}

/** A standard type name of each kind, which the columns of a table made from a query take from the query's columns. */
const KIND_TYPE_NAMES: Partial<Record<SqlType['kind'], string>> = {
  integer: 'INTEGER',
  decimal: 'DECIMAL',
  float: 'FLOAT',
  text: 'VARCHAR',
  boolean: 'BOOLEAN',
  date: 'DATE',
  timestamp: 'TIMESTAMP',
};

function createTable(statement: CreateTableStatement, run: RunContext): void {
  const { semantics } = run;
  const key = objectKey(run, statement.name);
  if (statement.ifNotExists && (run.database.table(key) || run.database.view(key))) return;
  assertNameFree(run, key, statement.name);
  const name = nameOf(semantics, statement.name.parts.at(-1) as Identifier);
  if (statement.query) {
    const { query } = statement;
    const relation = compileQuery(query, undefined, run).evaluate(undefined);
    const columns = relation.columns.map((column) => {
      const typeName = column.kind && KIND_TYPE_NAMES[column.kind];
      return {
        name: column.name,
        key: column.key,
        type:
          column.type ??
          (column.kind && semantics.queryColumnType?.(column.kind)) ??
          (typeName
            ? semantics.columnType({ name: typeName, arguments: [], start: query.start, end: query.end })
            : undefined),
        notNull: false,
        default: undefined,
      };
    });
    run.database.setTable({
      schema: { name, key, columns, keys: [], checks: [], foreignKeys: [] },
      rows: [...relation.rows],
    });
    return;
  }
  const schema: TableSchema = { name, key, columns: [], keys: [], checks: [], foreignKeys: [] };
  const [tableKey, ...otherKeyColumns] =
    statement.constraints.find((constraint) => constraint.kind === 'primaryKey')?.columns ?? [];
  const soleKey = tableKey && otherKeyColumns.length === 0 ? keyOf(run.semantics, tableKey) : undefined;
  for (const definition of statement.columns) addColumn(schema, definition, run, soleKey);
  for (const constraint of statement.constraints) addConstraint(schema, constraint, run);
  run.database.setTable({ schema, rows: [] });
}

// code-gauge-allow functionNcss -- One branch per column constraint, which a column definition may combine.
/** Adds a column, where `tableKey` is the key of the column that the table's constraint makes the only primary key. */
function addColumn(schema: TableSchema, definition: ColumnDefinition, run: RunContext, tableKey?: string): void {
  const { semantics } = run;
  const key = keyOf(semantics, definition.name);
  if (schema.columns.some((column) => column.key === key)) {
    throw new SqlRuntimeError(`列「${definition.name.text}」が2回定義されています。`, definition.name);
  }
  const type = semantics.columnType(definition.type);
  if (definition.type && !type) throw unsupported(`型「${definition.type.name}」`, definition.type);
  const column: ColumnSchema = {
    name: nameOf(semantics, definition.name),
    key,
    type,
    notNull: false,
    default: undefined,
    autoIncrement: semantics.autoIncrement(
      definition,
      key === tableKey || definition.constraints.some((constraint) => constraint.kind === 'primaryKey')
    ),
  };
  schema.columns.push(column);
  for (const constraint of definition.constraints) {
    switch (constraint.kind) {
      case 'notNull': {
        column.notNull = true;
        break;
      }
      case 'null':
      case 'autoIncrement': {
        break;
      }
      case 'default': {
        // Compiling now reports a default that refers to a column, which no database allows.
        compileExpression(constraint.value, emptyContext(run, 'DEFAULT'));
        column.default = constraint.value;
        break;
      }
      case 'primaryKey':
      case 'unique': {
        addConstraint(
          schema,
          { kind: constraint.kind, name: constraint.name, span: constraint.span, columns: [definition.name] },
          run
        );
        break;
      }
      case 'check': {
        addConstraint(
          schema,
          { kind: 'check', name: constraint.name, span: constraint.span, condition: constraint.condition },
          run
        );
        break;
      }
      case 'references': {
        if (semantics.foreignKeys === 'tableConstraints') break;
        addConstraint(
          schema,
          {
            kind: 'foreignKey',
            name: constraint.name,
            span: constraint.span,
            columns: [definition.name],
            references: constraint.references,
          },
          run
        );
        break;
      }
    }
  }
}

function addConstraint(schema: TableSchema, constraint: TableConstraint, run: RunContext): void {
  const { semantics } = run;
  const name = constraint.name && nameOf(semantics, constraint.name);
  const columnKeys = (names: readonly Identifier[]): string[] => schemaColumnKeys(schema, names, run);
  switch (constraint.kind) {
    case 'primaryKey': {
      if (schema.keys.some((key) => key.primary))
        throw new SqlRuntimeError('主キーは1つの表に1つだけ定義できます。', constraint.span);
      addPrimaryKey(schema, name, columnKeys(constraint.columns), run);
      break;
    }
    case 'unique': {
      schema.keys.push({ name, columns: columnKeys(constraint.columns), primary: false });
      break;
    }
    case 'check': {
      const table: Table = { schema, rows: [] };
      compileExpression(constraint.condition, tableContext(run, table, undefined, 'CHECK'));
      schema.checks.push({ name, condition: constraint.condition });
      break;
    }
    case 'foreignKey': {
      if (semantics.foreignKeys !== 'none')
        schema.foreignKeys.push(foreignKeyOf(schema, constraint, columnKeys(constraint.columns), name, run));
      break;
    }
  }
}

function schemaColumnKeys(schema: TableSchema, names: readonly Identifier[], run: RunContext): string[] {
  return names.map((columnName) => {
    const key = keyOf(run.semantics, columnName);
    if (!schema.columns.some((column) => column.key === key)) {
      throw new SqlRuntimeError(`表「${schema.name}」に列「${columnName.text}」がありません。`, columnName);
    }
    return key;
  });
}

function addPrimaryKey(schema: TableSchema, name: string | undefined, columns: string[], run: RunContext): void {
  if (!run.semantics.primaryKeyAllowsNull) {
    for (const column of schema.columns) if (columns.includes(column.key)) column.notNull = true;
  }
  schema.keys.push({ name, columns, primary: true });
}

function foreignKeyOf(
  schema: TableSchema,
  constraint: Extract<TableConstraint, { kind: 'foreignKey' }>,
  columns: string[],
  name: string | undefined,
  run: RunContext
): ForeignKey {
  const { references } = constraint;
  const parentKey = objectKey(run, references.table);
  const parent = parentKey === schema.key ? schema : run.database.table(parentKey)?.schema;
  if (!parent)
    throw new SqlRuntimeError(
      `外部キーが参照する表「${objectText(references.table)}」がありません。`,
      references.table
    );
  let referencedColumns: string[];
  if (references.columns) {
    referencedColumns = references.columns.map((columnName) => {
      const key = keyOf(run.semantics, columnName);
      if (!parent.columns.some((column) => column.key === key)) {
        throw new SqlRuntimeError(`表「${parent.name}」に列「${columnName.text}」がありません。`, columnName);
      }
      return key;
    });
  } else {
    const primary = parent.keys.find((key) => key.primary);
    if (!primary)
      throw new SqlRuntimeError(
        `表「${parent.name}」に主キーがないため、参照する列を書いてください。`,
        references.table
      );
    referencedColumns = primary.columns;
  }
  if (referencedColumns.length !== columns.length) {
    throw new SqlRuntimeError('外部キーの列の数と、参照する列の数が合いません。', constraint.span);
  }
  const isKey = (key: KeyConstraint): boolean =>
    key.columns.length === referencedColumns.length &&
    key.columns.every((column) => referencedColumns.includes(column));
  if (!parent.keys.some(isKey)) {
    throw new SqlRuntimeError('外部キーが参照する列には、主キーか一意性制約（UNIQUE）が必要です。', constraint.span);
  }
  return {
    name,
    columns,
    table: parent.key,
    referencedColumns,
    onDelete: references.onDelete,
    onUpdate: references.onUpdate,
  };
}

function createView(statement: CreateViewStatement, run: RunContext): void {
  const { semantics } = run;
  const key = objectKey(run, statement.name);
  if (!(statement.orReplace && run.database.view(key))) assertNameFree(run, key, statement.name);
  // Compiling now reports a missing table or column when the view is defined, as databases do.
  const compiled = compileQuery(
    statement.query,
    undefined,
    viewRun(run, key, statement.name.parts.at(-1) as Identifier)
  );
  if (statement.columns && statement.columns.length !== compiled.columns.length) {
    throw new SqlRuntimeError('ビューの列の名前の数が、問い合わせの列の数と合いません。', statement);
  }
  run.database.setView({
    name: nameOf(semantics, statement.name.parts.at(-1) as Identifier),
    key,
    columns: statement.columns?.map((column) => nameOf(semantics, column)),
    query: statement.query,
    source: run.source,
  });
}

function createIndex(statement: CreateIndexStatement, run: RunContext): void {
  const table = tableOf(run, statement.table);
  const key = objectKey(run, statement.name);
  if (run.database.index(key))
    throw new SqlRuntimeError(`索引「${objectText(statement.name)}」がすでにあります。`, statement.name);
  const columns = statement.columns.map((name) => table.schema.columns[columnIndex(table, run, name)].key);
  let constraint: KeyConstraint | undefined;
  if (statement.unique) {
    constraint = { name: nameOf(run.semantics, statement.name.parts.at(-1) as Identifier), columns, primary: false };
    const schema = { ...table.schema, keys: [...table.schema.keys, constraint] };
    run.database.setTable({ schema, rows: table.rows });
    enforceConstraints(run, schema.key, table.rows, 'insert');
  }
  run.database.setIndex(key, { name: objectText(statement.name), table: table.schema.key, constraint });
}

function drop(statement: DropStatement, run: RunContext): void {
  for (const name of statement.names) {
    const key = objectKey(run, name);
    const dropped = DROPS[statement.objectKind](run, key, name);
    if (!dropped && !statement.ifExists) {
      throw new SqlRuntimeError(
        `${OBJECT_KIND_NAMES[statement.objectKind]}「${objectText(name)}」がありません。`,
        name
      );
    }
  }
}

const DROPS: Readonly<
  Record<DropStatement['objectKind'], (run: RunContext, key: string, name: ObjectName) => boolean>
> = {
  table: dropTable,
  view: dropView,
  index: dropIndex,
  sequence: dropSequence,
};

const OBJECT_KIND_NAMES: Readonly<Record<DropStatement['objectKind'], string>> = {
  table: '表',
  view: 'ビュー',
  index: '索引',
  sequence: 'シーケンス',
};

function dropTable(run: RunContext, key: string, name: ObjectName): boolean {
  const table = run.database.table(key);
  if (!table) return false;
  const child = run.database
    .allTables()
    .find(
      (other) => other.schema.key !== key && other.schema.foreignKeys.some((foreignKey) => foreignKey.table === key)
    );
  if (child) {
    throw new SqlRuntimeError(
      `表「${table.schema.name}」は表「${child.schema.name}」から外部キーで参照されているため、削除できません。`,
      name
    );
  }
  run.database.dropTable(key);
  return true;
}

function dropView(run: RunContext, key: string): boolean {
  if (!run.database.view(key)) return false;
  run.database.dropView(key);
  return true;
}

function dropSequence(run: RunContext, key: string): boolean {
  if (!run.database.sequence(key)) return false;
  run.database.dropSequence(key);
  return true;
}

function dropIndex(run: RunContext, key: string): boolean {
  const index = run.database.index(key);
  if (!index) return false;
  const table = run.database.table(index.table);
  if (table && index.constraint) {
    const keys = table.schema.keys.filter((constraint) => constraint !== index.constraint);
    run.database.setTable({ schema: { ...table.schema, keys }, rows: table.rows });
  }
  run.database.dropIndex(key);
  return true;
}

function alterTable(statement: AlterTableStatement, run: RunContext): void {
  const table = tableOf(run, statement.table);
  const { action } = statement;
  const schema: TableSchema = {
    ...table.schema,
    columns: table.schema.columns.map((column) => ({ ...column })),
    keys: [...table.schema.keys],
    checks: [...table.schema.checks],
    foreignKeys: [...table.schema.foreignKeys],
  };
  switch (action.kind) {
    case 'addColumn': {
      addColumn(schema, action.column, run);
      const column = schema.columns.at(-1) as ColumnSchema;
      const value = storedValue(run, column, defaultOf(run, column)({ row: [], outer: undefined }));
      replaceChecked(run, table, { schema, rows: table.rows.map((row) => [...row, value]) });
      break;
    }
    case 'addConstraint': {
      addConstraint(schema, action.constraint, run);
      replaceChecked(run, table, { schema, rows: table.rows });
      break;
    }
    case 'dropColumn': {
      dropColumn(run, table, schema, action.column);
      break;
    }
    case 'renameColumn': {
      renameColumn(run, table, schema, action.from, action.to);
      break;
    }
    case 'renameTable': {
      renameTable(run, table, schema, action.to);
      break;
    }
  }
}

/** Stores a table whose schema gained a column or constraint, checking its rows against the new schema. */
function replaceChecked(run: RunContext, before: Table, updated: Table): void {
  const check = rowChecker(run, updated);
  for (const row of updated.rows) check(row);
  run.database.setTable(updated);
  enforceConstraints(run, updated.schema.key, before.rows, 'insert');
}

function dropColumn(run: RunContext, table: Table, schema: TableSchema, name: Identifier): void {
  const index = columnIndex(table, run, name);
  const key = schema.columns[index].key;
  const referenced =
    schema.keys.some((constraint) => constraint.columns.includes(key)) ||
    schema.foreignKeys.some((foreignKey) => foreignKey.columns.includes(key)) ||
    schema.checks.length > 0 ||
    run.database
      .allTables()
      .some((other) =>
        other.schema.foreignKeys.some(
          (foreignKey) => foreignKey.table === schema.key && foreignKey.referencedColumns.includes(key)
        )
      );
  if (referenced) throw unsupported('制約のある表の列の削除', name);
  if (schema.columns.length === 1) throw new SqlRuntimeError('表の最後の列は削除できません。', name);
  schema.columns.splice(index, 1);
  run.database.setTable({ schema, rows: table.rows.map((row) => row.filter((_, position) => position !== index)) });
}

function renameColumn(run: RunContext, table: Table, schema: TableSchema, from: Identifier, to: Identifier): void {
  const index = columnIndex(table, run, from);
  const oldKey = schema.columns[index].key;
  const newKey = keyOf(run.semantics, to);
  if (schema.columns.some((column) => column.key === newKey)) {
    throw new SqlRuntimeError(`列「${to.text}」はすでにあります。`, to);
  }
  if (schema.checks.length > 0) throw unsupported('検査制約のある表の列の名前の変更', from);
  schema.columns[index] = { ...schema.columns[index], name: nameOf(run.semantics, to), key: newKey };
  const rename = (keys: readonly string[]): string[] => keys.map((key) => (key === oldKey ? newKey : key));
  const renameReferenced = (foreignKey: ForeignKey): ForeignKey =>
    foreignKey.table === schema.key
      ? { ...foreignKey, referencedColumns: rename(foreignKey.referencedColumns) }
      : foreignKey;
  schema.keys = schema.keys.map((constraint) => ({ ...constraint, columns: rename(constraint.columns) }));
  schema.foreignKeys = schema.foreignKeys.map((foreignKey) => ({
    ...renameReferenced(foreignKey),
    columns: rename(foreignKey.columns),
  }));
  run.database.setTable({ schema, rows: table.rows });
  rewriteForeignKeys(run, schema.key, renameReferenced);
}

function renameTable(run: RunContext, table: Table, schema: TableSchema, to: ObjectName): void {
  const newKey = objectKey(run, to);
  assertNameFree(run, newKey, to);
  const oldKey = schema.key;
  const retarget = (foreignKey: ForeignKey): ForeignKey =>
    foreignKey.table === oldKey ? { ...foreignKey, table: newKey } : foreignKey;
  const renamed: TableSchema = {
    ...schema,
    name: nameOf(run.semantics, to.parts.at(-1) as Identifier),
    key: newKey,
    foreignKeys: schema.foreignKeys.map(retarget),
  };
  run.database.renameTable(oldKey, { schema: renamed, rows: table.rows });
  rewriteForeignKeys(run, newKey, retarget);
}

/** Rewrites the foreign keys of every table other than `exceptKey`. */
function rewriteForeignKeys(run: RunContext, exceptKey: string, rewrite: (foreignKey: ForeignKey) => ForeignKey): void {
  for (const other of run.database.allTables()) {
    if (other.schema.key === exceptKey) continue;
    const foreignKeys = other.schema.foreignKeys.map(rewrite);
    run.database.setTable({ schema: { ...other.schema, foreignKeys }, rows: other.rows });
  }
}
