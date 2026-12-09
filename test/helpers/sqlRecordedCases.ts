import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, test } from 'vitest';
import { z } from 'zod';

import { loadSqlInterpreter, type SqlDialectName } from '../../src/sql/dialects';
import type { SqlCell, SqlExecution } from '../../src/sql/execute';

// Compares the runtime with outcomes that real databases recorded, by the rules the recordings were compared by:
// numbers as numbers, nulls equal, rows in order only when the query orders them, errors by the failing statement, and
// the tables after a modifying statement.

const NUMBER_TYPES = new Set(['integer', 'decimal', 'float']);
const DIALECT_FIXTURES_DIR = 'test/fixtures/sqlDialectCases';

const recordedValue = z.union([z.null(), z.object({ type: z.string(), value: z.string() })]);
const recordedTable = z.object({
  columns: z.array(z.object({ name: z.string() })),
  rows: z.array(z.array(recordedValue)),
});
export const recordedQuery = z.object({
  sql: z.string(),
  ordered: z.boolean(),
  result: recordedTable.optional(),
  error: z.object({ statement: z.number() }).optional(),
  tables: z.array(recordedTable.extend({ name: z.string() })).optional(),
});
const dialectFixture = z.object({ setup: z.string(), queries: z.array(recordedQuery.extend({ name: z.string() })) });

export type RecordedQuery = z.infer<typeof recordedQuery>;
type RecordedValue = z.infer<typeof recordedValue>;

/** Queries expected to fail, as `<case>/<query name>` under the reason the runtime differs. */
export type UnsupportedQueries = Readonly<Record<string, readonly string[]>>;

/**
 * Runs every query recorded on one database under `test/fixtures/sqlDialectCases/<dialect>/` in that dialect and
 * compares it with the recording, column names included. The queries in `unsupported` are expected to fail, so that
 * supporting one later shows.
 */
export function describeDialectCases(dialect: SqlDialectName, unsupported: UnsupportedQueries): void {
  const expectedFailures = new Set(Object.values(unsupported).flat());
  const directory = path.join(DIALECT_FIXTURES_DIR, dialect);
  describe(dialect, () => {
    for (const file of fixtureFiles(directory)) {
      const caseName = path.relative(directory, file).replace(/\.json$/, '');
      const { setup, queries } = dialectFixture.parse(JSON.parse(readFileSync(file, 'utf8')));
      describe(caseName, () => {
        for (const recorded of queries) {
          const queryName = `${caseName}/${recorded.name}`;
          expectedFailures.delete(queryName);
          (Object.values(unsupported).some((names) => names.includes(queryName)) ? test.fails : test)(
            recorded.name,
            async () => {
              await expectRecordedOutcome(dialect, setup, recorded, { columnNames: true });
            }
          );
        }
      });
    }
    test('lists only recorded queries as unsupported', () => {
      expect([...expectedFailures]).toEqual([]);
    });
  });
}

function fixtureFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true })
    .toSorted((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) =>
      entry.isDirectory() ? fixtureFiles(path.join(directory, entry.name)) : [path.join(directory, entry.name)]
    );
}

/** Runs `recorded` after `setup` in `dialect` and expects the outcome the database recorded. */
export async function expectRecordedOutcome(
  dialect: SqlDialectName,
  setup: string,
  recorded: RecordedQuery,
  { columnNames }: { columnNames: boolean }
): Promise<void> {
  const interpreter = await loadSqlInterpreter(dialect);
  const execution = interpreter.execute(setup, recorded.sql);
  expect(outcomeOf(execution, recorded, columnNames)).toEqual(recordedOutcome(recorded, columnNames));
}

/** An outcome in a form where equal outcomes are equal strings. */
interface Outcome {
  error?: number;
  result?: string;
  tables?: string[];
}

function outcomeOf(execution: SqlExecution, recorded: RecordedQuery, columnNames: boolean): Outcome | string {
  if (execution.kind === 'limitExceeded') return `limit exceeded in ${execution.part}`;
  if (execution.kind === 'error') {
    return execution.error.part === 'query'
      ? { error: execution.error.statement }
      : `setup failed: ${execution.error.message}`;
  }
  const outcome: Outcome = {};
  if (execution.result) outcome.result = tableKey(execution.result, recorded.ordered, columnNames, cellKey);
  if (recorded.tables) {
    outcome.tables = execution.tables
      .map((table) => `${table.name.toLowerCase()}=${tableKey(table, false, columnNames, cellKey)}`)
      .toSorted();
  }
  return outcome;
}

function recordedOutcome(recorded: RecordedQuery, columnNames: boolean): Outcome {
  if (recorded.error) return { error: recorded.error.statement };
  const outcome: Outcome = {};
  if (recorded.result) {
    outcome.result = tableKey(named(recorded.result), recorded.ordered, columnNames, recordedValueKey);
  }
  if (recorded.tables) {
    outcome.tables = recorded.tables
      .map((table) => `${table.name.toLowerCase()}=${tableKey(named(table), false, columnNames, recordedValueKey)}`)
      .toSorted();
  }
  return outcome;
}

function named(table: z.infer<typeof recordedTable>): { columns: string[]; rows: RecordedValue[][] } {
  return { columns: table.columns.map((column) => column.name), rows: table.rows };
}

function tableKey<Cell>(
  table: { columns: readonly string[]; rows: readonly (readonly Cell[])[] },
  ordered: boolean,
  columnNames: boolean,
  key: (cell: Cell) => string
): string {
  const rows = table.rows.map((row) => row.map(key).join(' | '));
  if (!ordered) rows.sort();
  const columns = columnNames ? JSON.stringify(table.columns) : `${table.columns.length} columns`;
  return `${columns}: ${rows.join(' / ')}`;
}

function cellKey(cell: SqlCell): string {
  if (cell === null) return 'null';
  if (typeof cell === 'number' || typeof cell === 'bigint') return `number:${normalizeNumber(String(cell))}`;
  if (typeof cell === 'object') return `number:${normalizeNumber(cell.decimal)}`;
  return `${typeof cell}:${String(cell)}`;
}

function recordedValueKey(value: RecordedValue): string {
  if (value === null) return 'null';
  if (NUMBER_TYPES.has(value.type)) return `number:${normalizeNumber(value.value)}`;
  // PostgreSQL records truth values as `t` and `f`, and Oracle as `true` and `false`.
  if (value.type === 'boolean') return `boolean:${value.value === 't' || value.value === 'true'}`;
  return `string:${value.value}`;
}

/** Writes a number's text without exponent, a plus sign, or redundant zeros, so that `1.50` and `1.5` read alike. */
function normalizeNumber(text: string): string {
  const match = /^([+-]?)(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(text.trim());
  if (!match) return text.trim().toLowerCase();
  const [, sign = '', integer = '', fraction = '', exponent = '0'] = match;
  let digits = integer + fraction;
  let point = integer.length + Number(exponent);
  if (point < 0) {
    digits = '0'.repeat(-point) + digits;
    point = 0;
  }
  digits = digits.padEnd(point, '0');
  const whole = digits.slice(0, point).replace(/^0+/, '') || '0';
  const decimals = digits.slice(point).replace(/0+$/, '');
  const negative = sign === '-' && (whole !== '0' || decimals !== '');
  return `${negative ? '-' : ''}${whole}${decimals ? `.${decimals}` : ''}`;
}
