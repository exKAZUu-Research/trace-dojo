// oxlint-disable unicorn/no-null -- SQL NULL is represented as null, apart from undefined for an absent value.
import { SqlRuntimeError } from '../errors';
import type { ForeignKey, KeyConstraint, Row, Table, TableSchema } from '../storage';
import type { SqlValue } from '../values';
import { keyOfValue } from './expressions';
import type { RunContext } from './scope';

export type Modification = 'insert' | 'update' | 'delete';

/**
 * Checks a table's keys and foreign keys after a statement changed its rows from `before`, and applies the referential
 * actions of the tables that refer to it. Checking once per statement follows the standard, under which a statement
 * may pass through states that break a constraint as long as it ends in one that keeps it.
 */
export function enforceConstraints(
  run: RunContext,
  tableKey: string,
  before: readonly Row[],
  modification: Modification
): void {
  const table = run.database.table(tableKey);
  if (!table) return;
  checkKeys(run, table);
  for (const foreignKey of table.schema.foreignKeys) checkForeignKey(run, table, foreignKey);
  if (modification === 'insert') return;
  for (const child of run.database.allTables()) {
    for (const foreignKey of child.schema.foreignKeys) {
      if (foreignKey.table === tableKey)
        applyReferentialAction(run, table, before, child.schema.key, foreignKey, modification);
    }
  }
}

function indicesOf(table: Table, columns: readonly string[]): number[] {
  return columns.map((key) => table.schema.columns.findIndex((column) => column.key === key));
}

function rowKey(row: Row, indices: readonly number[], run: RunContext): string | undefined {
  const values = indices.map((index) => row[index]);
  if (values.includes(null)) return undefined;
  return values.map((value) => keyOfValue(value, { run })).join('\u0000');
}

function describe(row: Row, indices: readonly number[]): string {
  return indices.map((index) => String(row[index])).join(', ');
}

function checkKeys(run: RunContext, table: Table): void {
  for (const constraint of table.schema.keys) {
    const indices = indicesOf(table, constraint.columns);
    const seen = new Set<string>();
    for (const row of table.rows) {
      run.budget.spend();
      const key = rowKey(row, indices, run);
      if (key === undefined) continue;
      if (seen.has(key)) throw duplicateKey(table, constraint, row, indices);
      seen.add(key);
    }
  }
}

/** Checks that the row at `position` of a table's rows, which a statement just changed, keeps its keys unique. */
export function checkRowKeys(run: RunContext, schema: TableSchema, rows: readonly Row[], position: number): void {
  const table: Table = { schema, rows };
  for (const constraint of schema.keys) {
    const indices = indicesOf(table, constraint.columns);
    const key = rowKey(rows[position], indices, run);
    if (key === undefined) continue;
    for (const [other, row] of rows.entries()) {
      run.budget.spend();
      if (other !== position && rowKey(row, indices, run) === key) throw duplicateKey(table, constraint, row, indices);
    }
  }
}

/** The rows that share a unique key with `row`, with the key they share. */
export function conflictingRows(
  run: RunContext,
  schema: TableSchema,
  rows: readonly Row[],
  row: Row
): { position: number; constraint: KeyConstraint }[] {
  const table: Table = { schema, rows };
  return schema.keys.flatMap((constraint) => {
    const indices = indicesOf(table, constraint.columns);
    const key = rowKey(row, indices, run);
    if (key === undefined) return [];
    return rows.flatMap((other, position) => {
      run.budget.spend();
      return rowKey(other, indices, run) === key ? [{ position, constraint }] : [];
    });
  });
}

function duplicateKey(table: Table, constraint: KeyConstraint, row: Row, indices: readonly number[]): SqlRuntimeError {
  const what = constraint.primary ? '主キー' : '一意性制約（UNIQUE）';
  return new SqlRuntimeError(`表「${table.schema.name}」の${what}の値（${describe(row, indices)}）が重複しています。`);
}

function checkForeignKey(run: RunContext, table: Table, foreignKey: ForeignKey): void {
  const parent = run.database.table(foreignKey.table);
  if (!parent) throw new SqlRuntimeError(`外部キーが参照する表「${foreignKey.table}」がありません。`);
  const parentKeys = keySet(run, parent, foreignKey.referencedColumns);
  const indices = indicesOf(table, foreignKey.columns);
  for (const row of table.rows) {
    run.budget.spend();
    const key = rowKey(row, indices, run);
    if (key !== undefined && !parentKeys.has(key)) {
      throw new SqlRuntimeError(
        `表「${table.schema.name}」の外部キーの値（${describe(row, indices)}）が、表「${parent.schema.name}」にありません。`
      );
    }
  }
}

function keySet(run: RunContext, table: Table, columns: readonly string[]): Set<string> {
  const indices = indicesOf(table, columns);
  const keys = new Set<string>();
  for (const row of table.rows) {
    const key = rowKey(row, indices, run);
    if (key !== undefined) keys.add(key);
  }
  return keys;
}

/** Applies a foreign key's `ON DELETE` or `ON UPDATE` to the rows that referred to keys the parent no longer has. */
// code-gauge-allow functionCognitiveComplexity -- One branch per referential action, applied while scanning the child rows once.
// code-gauge-allow functionNcss -- One branch per referential action, applied while scanning the child rows once.
function applyReferentialAction(
  run: RunContext,
  parent: Table,
  before: readonly Row[],
  childKey: string,
  foreignKey: ForeignKey,
  modification: Modification
): void {
  const replacements = removedKeys(run, parent, before, foreignKey, modification);
  if (replacements.size === 0) return;
  const child = run.database.table(childKey);
  if (!child) return;
  const indices = indicesOf(child, foreignKey.columns);
  const action = modification === 'delete' ? foreignKey.onDelete : foreignKey.onUpdate;
  let changed = false;
  const rows: Row[] = [];
  for (const row of child.rows) {
    run.budget.spend();
    const key = rowKey(row, indices, run);
    const replacement = key === undefined ? undefined : replacements.get(key);
    if (!replacement) {
      rows.push(row);
      continue;
    }
    changed = true;
    if (action === 'noAction' || action === 'restrict') {
      const verb = modification === 'delete' ? '削除' : '変更';
      throw new SqlRuntimeError(
        `表「${parent.schema.name}」の行は表「${child.schema.name}」から外部キーで参照されているため、${verb}できません。`
      );
    }
    if (action === 'setDefault') {
      throw new SqlRuntimeError('ON DELETE SET DEFAULT と ON UPDATE SET DEFAULT は、この採点環境では使えません。');
    }
    if (action === 'setNull')
      rows.push(
        withValues(
          row,
          indices,
          indices.map(() => null)
        )
      );
    else if (modification === 'update') rows.push(withValues(row, indices, replacement));
  }
  if (!changed) return;
  checkNotNull(child, rows);
  run.database.setTable({ schema: child.schema, rows });
  const childModification = action === 'cascade' && modification === 'delete' ? 'delete' : 'update';
  enforceConstraints(run, childKey, child.rows, childModification);
}

/** Maps each key that the parent's rows no longer have to its new values after an UPDATE, or to none after a DELETE. */
function removedKeys(
  run: RunContext,
  parent: Table,
  before: readonly Row[],
  foreignKey: ForeignKey,
  modification: Modification
): Map<string, SqlValue[]> {
  const parentIndices = indicesOf(parent, foreignKey.referencedColumns);
  const remaining = keySet(run, parent, foreignKey.referencedColumns);
  const replacements = new Map<string, SqlValue[]>();
  for (const [index, row] of before.entries()) {
    const key = rowKey(row, parentIndices, run);
    if (key === undefined || remaining.has(key)) continue;
    // An UPDATE keeps each row in its place, which pairs the old key with its new values.
    const after = modification === 'update' ? parent.rows[index] : undefined;
    replacements.set(key, after ? parentIndices.map((position) => after[position]) : []);
  }
  return replacements;
}

export function checkNotNull(table: Table, rows: readonly Row[]): void {
  for (const row of rows) {
    for (const [position, column] of table.schema.columns.entries()) {
      if (column.notNull && row[position] === null) {
        throw new SqlRuntimeError(`表「${table.schema.name}」の列「${column.name}」に NULL は入れられません。`);
      }
    }
  }
}

function withValues(row: Row, indices: readonly number[], values: readonly SqlValue[]): Row {
  const updated = [...row];
  for (const [position, index] of indices.entries()) updated[index] = values[position];
  return updated;
}
