import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, test } from 'vitest';
import { z } from 'zod';

import { loadSqlInterpreter, type SqlDialectName } from '../../src/sql/dialects';
import type { SqlCell, SqlExecution } from '../../src/sql/execute';

// Each fixture holds the queries that the four real databases ran from the same SQL with the same result, and each
// database's recorded outcome, copied unedited.
const FIXTURES_DIR = 'test/fixtures/sqlCases';
const DIALECTS = ['sqlite', 'postgresql', 'mysql', 'oracle'] as const satisfies readonly SqlDialectName[];
const NUMBER_TYPES = new Set(['integer', 'decimal', 'float']);

// Queries that the four databases happen to agree on but this runtime does not support, with the reason. Each is
// expected to fail, so that supporting it later shows here.
const UNSUPPORTED = new Map([
  [
    'stage1/date/日付どうしの引き算',
    'Subtracting dates means different things per database (days, a number made of the digits, or the year), and values carry no date type to tell a date from text.',
  ],
  [
    'stage1/distinct/ALL (postgresql)',
    'The PostgreSQL grammar does not parse SELECT ALL, which only restates the default.',
  ],
]);

const recordedValue = z.union([z.null(), z.object({ type: z.string(), value: z.string() })]);
const recordedTable = z.object({ columns: z.array(z.unknown()), rows: z.array(z.array(recordedValue)) });
const recordedQuery = z.object({
  sql: z.string(),
  ordered: z.boolean(),
  result: recordedTable.optional(),
  error: z.object({ statement: z.number() }).optional(),
  tables: z.array(recordedTable.extend({ name: z.string() })).optional(),
});
const fixture = z.object({
  setup: z.string(),
  queries: z.array(z.object({ name: z.string(), dialects: z.record(z.enum(DIALECTS), recordedQuery) })),
});

type RecordedQuery = z.infer<typeof recordedQuery>;

/** An outcome in a form where equal outcomes are equal strings, by the rules the recorded results were compared by. */
interface Outcome {
  error?: number;
  result?: string;
  tables?: string[];
}

for (const stage of readdirSync(FIXTURES_DIR).toSorted()) {
  describe(stage, () => {
    for (const file of readdirSync(path.join(FIXTURES_DIR, stage)).toSorted()) {
      const { setup, queries } = fixture.parse(JSON.parse(readFileSync(path.join(FIXTURES_DIR, stage, file), 'utf8')));
      const caseName = file.replace(/\.json$/, '');
      describe(caseName, () => {
        for (const { name, dialects } of queries) {
          for (const dialect of DIALECTS) {
            const title = `${name} (${dialect})`;
            const unsupported =
              UNSUPPORTED.has(`${stage}/${caseName}/${name}`) || UNSUPPORTED.has(`${stage}/${caseName}/${title}`);
            (unsupported ? test.fails : test)(title, async () => {
              const recorded = dialects[dialect];
              const interpreter = await loadSqlInterpreter(dialect);
              const execution = interpreter.execute(setup, recorded.sql);
              expect(outcomeOf(execution, recorded)).toEqual(recordedOutcome(recorded));
            });
          }
        }
      });
    }
  });
}

function outcomeOf(execution: SqlExecution, recorded: RecordedQuery): Outcome | string {
  if (execution.kind === 'limitExceeded') return `limit exceeded in ${execution.part}`;
  if (execution.kind === 'error') {
    return execution.error.part === 'query'
      ? { error: execution.error.statement }
      : `setup failed: ${execution.error.message}`;
  }
  const outcome: Outcome = {};
  if (execution.result) outcome.result = tableKey(execution.result, recorded.ordered, cellKey);
  if (recorded.tables) {
    outcome.tables = execution.tables
      .map((table) => `${table.name.toLowerCase()}=${tableKey(table, false, cellKey)}`)
      .toSorted();
  }
  return outcome;
}

function recordedOutcome(recorded: RecordedQuery): Outcome {
  if (recorded.error) return { error: recorded.error.statement };
  const outcome: Outcome = {};
  if (recorded.result) outcome.result = tableKey(recorded.result, recorded.ordered, recordedValueKey);
  if (recorded.tables) {
    outcome.tables = recorded.tables
      .map((table) => `${table.name.toLowerCase()}=${tableKey(table, false, recordedValueKey)}`)
      .toSorted();
  }
  return outcome;
}

function tableKey<Cell>(
  table: { columns: unknown[]; rows: Cell[][] },
  ordered: boolean,
  key: (cell: Cell) => string
): string {
  const rows = table.rows.map((row) => row.map(key).join(' | '));
  if (!ordered) rows.sort();
  return `${table.columns.length} columns: ${rows.join(' / ')}`;
}

function cellKey(cell: SqlCell): string {
  if (cell === null) return 'null';
  if (typeof cell === 'number') return `number:${normalizeNumber(String(cell))}`;
  return `${typeof cell}:${String(cell)}`;
}

function recordedValueKey(value: z.infer<typeof recordedValue>): string {
  if (value === null) return 'null';
  if (NUMBER_TYPES.has(value.type)) return `number:${normalizeNumber(value.value)}`;
  return `${value.type === 'boolean' ? 'boolean' : 'string'}:${value.value}`;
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
