import type { Expression, Query, ReferentialAction } from './ast';
import { SqlRuntimeError } from './errors';
import type { SqlType } from './types';
import type { SqlValue } from './values';

// The tables and views of one run, kept in memory. Tables are replaced rather than changed in place, so that a snapshot
// of the catalog's maps is enough to roll back a transaction.

export type Row = readonly SqlValue[];

export interface ColumnSchema {
  /** The name as the database keeps it, which results show. */
  name: string;
  key: string;
  type: SqlType | undefined;
  notNull: boolean;
  default: Expression | undefined;
  /** How the column numbers rows that give it no value, if it does. */
  autoIncrement?: AutoIncrement;
}

export interface AutoIncrement {
  /**
   * What the next number follows: the last number given, ignoring written values (`sequence`); the largest number
   * given or written (`afterLargest`), or the same kept after `ROLLBACK` as `sequence` keeps it (`afterLargestKept`);
   * or the largest value the table holds now (`afterCurrentLargest`).
   */
  next: 'sequence' | 'afterLargest' | 'afterLargestKept' | 'afterCurrentLargest';
  /** Whether a written value is numbered as if left out, as null is in SQLite and MySQL. */
  numbers: (value: SqlValue) => boolean;
}

/** A primary key or a unique constraint, by the keys of its columns. */
export interface KeyConstraint {
  name: string | undefined;
  columns: string[];
  primary: boolean;
}

export interface CheckConstraint {
  name: string | undefined;
  condition: Expression;
}

export interface ForeignKey {
  name: string | undefined;
  columns: string[];
  /** The key of the referenced table. */
  table: string;
  referencedColumns: string[];
  onDelete: ReferentialAction;
  onUpdate: ReferentialAction;
}

export interface TableSchema {
  name: string;
  key: string;
  columns: ColumnSchema[];
  keys: KeyConstraint[];
  checks: CheckConstraint[];
  foreignKeys: ForeignKey[];
}

export interface Table {
  readonly schema: TableSchema;
  readonly rows: readonly Row[];
}

export interface View {
  name: string;
  key: string;
  columns: string[] | undefined;
  query: Query;
  /** The source the query's spans refer to, for naming its columns. */
  source: string;
}

export interface Index {
  name: string;
  table: string;
  /** The unique constraint the index added, which dropping the index removes. */
  constraint: KeyConstraint | undefined;
}

interface CatalogState {
  readonly tables: ReadonlyMap<string, Table>;
  readonly views: ReadonlyMap<string, View>;
  readonly indexes: ReadonlyMap<string, Index>;
  readonly lastNumbers: ReadonlyMap<string, bigint>;
  readonly counters: ReadonlyMap<string, Counter>;
}

interface Counter {
  last: bigint;
}

/** A sequence and the number it gave last, which is `undefined` until it gives one. */
export interface Sequence {
  name: string;
  next: bigint;
  increment: bigint;
  current: bigint | undefined;
}

/** The numbering that keeps a table's counter outside the transactions' state. */
const KEPT_NUMBERING = new Set<AutoIncrement['next'] | undefined>(['sequence', 'afterLargestKept']);

export class Database {
  private tables = new Map<string, Table>();
  private views = new Map<string, View>();
  private indexes = new Map<string, Index>();
  /** The last number each table's `afterLargest` column gave or took, by the table's key. */
  private lastNumbers = new Map<string, bigint>();
  /**
   * The last number each table's `sequence` or `afterLargestKept` column gave or took, by the table's key. The snapshots
   * share each table's counter, which changes in place, so a number stays used after `ROLLBACK`, while a table created
   * in the rolled-back work takes its own counter away with it.
   */
  private counters = new Map<string, Counter>();
  private generated: bigint | undefined;
  /**
   * The sequences by key, outside the transactions' state: a number a sequence gave stays used after `ROLLBACK`, as
   * databases keep it.
   */
  private sequences = new Map<string, Sequence>();
  /** The state that `ROLLBACK` returns to. */
  private committed: CatalogState = this.state();
  private savepoints: { key: string; state: CatalogState }[] = [];
  /** Whether `BEGIN` opened the current transaction, which autocommit then leaves open. */
  private explicit = false;

  constructor(private readonly autocommit: boolean) {}

  table(key: string): Table | undefined {
    return this.tables.get(key);
  }

  view(key: string): View | undefined {
    return this.views.get(key);
  }

  index(key: string): Index | undefined {
    return this.indexes.get(key);
  }

  allTables(): Table[] {
    return [...this.tables.values()];
  }

  setTable(table: Table): void {
    const { key, columns } = table.schema;
    this.tables.set(key, table);
    // The counter exists from the table's creation, so that the snapshot of a later `BEGIN` shares it.
    if (!this.counters.has(key) && columns.some((column) => KEPT_NUMBERING.has(column.autoIncrement?.next))) {
      this.counters.set(key, { last: 0n });
    }
  }

  /** Replaces a table under a new key, keeping its place among the tables, and moves its indexes to the new key. */
  renameTable(oldKey: string, table: Table): void {
    this.tables = new Map(
      [...this.tables].map(([key, value]) => (key === oldKey ? [table.schema.key, table] : [key, value]))
    );
    for (const [indexKey, index] of this.indexes) {
      // Indexes are replaced, not changed, because a savepoint's snapshot shares them.
      if (index.table === oldKey) this.indexes.set(indexKey, { ...index, table: table.schema.key });
    }
    const lastNumber = this.lastNumbers.get(oldKey);
    this.lastNumbers.delete(oldKey);
    if (lastNumber !== undefined) this.lastNumbers.set(table.schema.key, lastNumber);
    const counter = this.counters.get(oldKey);
    this.counters.delete(oldKey);
    if (counter) this.counters.set(table.schema.key, counter);
  }

  dropTable(key: string): void {
    this.tables.delete(key);
    this.lastNumbers.delete(key);
    this.counters.delete(key);
    for (const [indexKey, index] of this.indexes) if (index.table === key) this.indexes.delete(indexKey);
  }

  lastNumber(tableKey: string): bigint | undefined {
    return this.lastNumbers.get(tableKey);
  }

  setLastNumber(tableKey: string, value: bigint): void {
    this.lastNumbers.set(tableKey, value);
  }

  nextCountedNumber(tableKey: string): bigint {
    const counter = this.counter(tableKey);
    counter.last += 1n;
    return counter.last;
  }

  noteCountedNumber(tableKey: string, value: bigint): void {
    const counter = this.counter(tableKey);
    if (value > counter.last) counter.last = value;
  }

  private counter(tableKey: string): Counter {
    const counter = this.counters.get(tableKey);
    if (!counter) throw new Error(`No counter for table ${tableKey}`);
    return counter;
  }

  /**
   * The first number that the last `INSERT` to number rows gave an auto-increment column. It belongs to the session,
   * so a rollback keeps it.
   */
  get firstGeneratedNumber(): bigint | undefined {
    return this.generated;
  }

  noteGeneratedNumber(value: bigint): void {
    this.generated = value;
  }

  sequence(key: string): Sequence | undefined {
    return this.sequences.get(key);
  }

  setSequence(key: string, sequence: Sequence): void {
    this.sequences.set(key, sequence);
  }

  dropSequence(key: string): void {
    this.sequences.delete(key);
  }

  /** Gives the next number of a sequence, which it then holds as its current number. */
  nextValue(key: string, name: string): bigint {
    const sequence = this.existingSequence(key, name);
    sequence.current = sequence.next;
    sequence.next += sequence.increment;
    return sequence.current;
  }

  /** The number a sequence gave last, which a run must ask the sequence for first. */
  currentValue(key: string, name: string): bigint {
    const { current } = this.existingSequence(key, name);
    if (current === undefined) {
      throw new SqlRuntimeError(`シーケンス「${name}」の現在の値は、次の値を取り出すまで決まりません。`);
    }
    return current;
  }

  private existingSequence(key: string, name: string): Sequence {
    const sequence = this.sequences.get(key);
    if (!sequence) throw new SqlRuntimeError(`シーケンス「${name}」がありません。`);
    return sequence;
  }

  setView(view: View): void {
    this.views.set(view.key, view);
  }

  dropView(key: string): void {
    this.views.delete(key);
  }

  setIndex(key: string, index: Index): void {
    this.indexes.set(key, index);
  }

  dropIndex(key: string): void {
    this.indexes.delete(key);
  }

  /** The number of cells in all tables, which {@link LIMITS.maxSlots} bounds. */
  cellCount(): number {
    let count = 0;
    for (const table of this.tables.values()) count += table.rows.length * table.schema.columns.length;
    return count;
  }

  /** Whether `BEGIN` or `SAVEPOINT` opened the current transaction. */
  get inExplicitTransaction(): boolean {
    return this.explicit;
  }

  begin(): void {
    this.explicit = true;
  }

  commit(): void {
    this.committed = this.state();
    this.savepoints = [];
    this.explicit = false;
  }

  rollback(): void {
    this.restore(this.committed);
    this.savepoints = [];
    this.explicit = false;
  }

  savepoint(key: string): void {
    this.explicit = true;
    this.savepoints.push({ key, state: this.state() });
  }

  rollbackTo(key: string, name: string): void {
    const index = this.savepointIndex(key, name);
    this.restore(this.savepoints[index].state);
    this.savepoints.length = index + 1;
  }

  release(key: string, name: string): void {
    this.savepoints.length = this.savepointIndex(key, name);
  }

  /** Ends a statement, which commits it when autocommit applies. */
  endStatement(): void {
    if (this.autocommit && !this.explicit) this.commit();
  }

  private savepointIndex(key: string, name: string): number {
    const index = this.savepoints.findLastIndex((savepoint) => savepoint.key === key);
    if (index === -1) throw new SqlRuntimeError(`セーブポイント「${name}」がありません。`);
    return index;
  }

  private state(): CatalogState {
    return {
      tables: new Map(this.tables),
      views: new Map(this.views),
      indexes: new Map(this.indexes),
      lastNumbers: new Map(this.lastNumbers),
      counters: new Map(this.counters),
    };
  }

  private restore(state: CatalogState): void {
    this.tables = new Map(state.tables);
    this.views = new Map(state.views);
    this.indexes = new Map(state.indexes);
    this.lastNumbers = new Map(state.lastNumbers);
    this.counters = new Map(state.counters);
  }
}
