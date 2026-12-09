import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, test } from 'vitest';
import { z } from 'zod';

import { loadSqlInterpreter, type SqlDialectName } from '../../src/sql/dialects';
import type { SqlCell, SqlExecution } from '../../src/sql/execute';

// Each fixture holds one case's setup for a database and every query of the case that the database ran, with the
// database's recorded outcome copied unedited. Unlike `sqlCases.test.ts`, it compares column names too.
const FIXTURES_DIR = 'test/fixtures/sqlDialectCases';
const NUMBER_TYPES = new Set(['integer', 'decimal', 'float']);

// Queries that this runtime does not run as the database did, by `<case>/<query name>` under the reason. Each is
// expected to fail, so that supporting it later shows here.
const UNSUPPORTED: Partial<Record<SqlDialectName, Readonly<Record<string, readonly string[]>>>> = {
  sqlite: {
    'CAST converts as a column of the type stores a value, which keeps text that is not wholly a number; SQLite casts the numeric prefix.':
      [
        'stage1/cast/数でない文字列を整数に',
        'stage1/cast/小数の文字列を整数に',
        'stage1/cast/小数を整数に（丸めか切り捨てか）',
        'stage1/cast/文字列を日付に',
      ],
    'Comparison converts text beside a number to a number; SQLite orders numbers before text unless a column converts the other side.':
      [
        'stage1/where-compare/文字列の列と数の定数',
        'dialect/sqlite/typeof-affinity/文字列と数の比べ方',
        'dialect/mysql/concat-logic/|| は OR',
      ],
    'A result column that names a column takes the name as the query writes it; SQLite takes the name the table defines.':
      ['stage1/select-columns/列名を大文字で書く', 'stage1/literals/引用符で囲んだ大文字の識別子'],
    'A double-quoted name that names no column is an error; SQLite reads it as a string.': [
      'dialect/mysql/quoting/二重引用符の文字列',
    ],
    'Select-list aliases are not visible in WHERE and HAVING.': [
      'stage1/select-columns/別名を WHERE で使う',
      'stage2/having/別名を HAVING で使う',
    ],
    'A column outside GROUP BY and aggregates is rejected; SQLite takes it from one of the rows.': [
      'stage2/aggregate/集計と列を並べる（GROUP BY なし）',
      'stage2/group-by/まとめていない列を SELECT',
      'stage2/group-by/主キーでまとめて他の列を SELECT',
      'stage2/join-aggregate/キーだけでまとめて名前を SELECT',
    ],
    'GROUP BY reads a number as a constant, not as the position of a select-list item.': [
      'stage2/group-by/列の番号でまとめる',
    ],
    'SELECT * puts the USING columns first; SQLite keeps the order of the left table.': [
      'stage2/join-syntax/USING ですべての列',
    ],
    'A scalar subquery that returns several rows is an error; SQLite takes the first row.': [
      'stage3/subquery-scalar/複数の行を返す副問い合わせ',
    ],
    'Unique keys are checked once per statement; SQLite checks each row as it changes.': [
      'stage1/update/主キーをずらす',
    ],
    'Foreign keys are enforced; SQLite does not check them unless a pragma turns the check on.': [
      'stage3/constraint-foreign-key/ない親を参照',
      'stage3/constraint-foreign-key/参照されている親を消す',
      'stage3/constraint-foreign-key/参照されている親のキーを変える',
      'stage3/constraint-foreign-key/子の参照をない親に変える',
      'stage3/constraint-foreign-key/ON DELETE CASCADE',
      'stage3/constraint-foreign-key/ON DELETE SET NULL',
      'stage3/constraint-foreign-key/参照されている表を DROP',
    ],
    'Primary keys reject NULL and tables have no rowid; SQLite numbers an INTEGER PRIMARY KEY and lets other keys hold NULL.':
      [
        'stage3/auto-number/番号を省いて入れる',
        'stage3/auto-number/番号を指定して入れる',
        'stage3/auto-number/消した番号は使い直さない',
        'stage3/auto-number/番号を指定した後に省いて入れる',
        'stage3/auto-number/番号に NULL を書く',
        'stage3/constraint-unique/主キーに NULL',
        'stage3/constraint-unique/複数の列の主キーに NULL',
        'dialect/sqlite/rowid/rowid',
        'dialect/sqlite/rowid/INTEGER PRIMARY KEY は rowid',
        'dialect/sqlite/rowid/INTEGER PRIMARY KEY を省くと番号が振られる',
        'dialect/sqlite/rowid/INTEGER PRIMARY KEY に NULL',
        'dialect/mysql/auto-increment/番号に 0 を書く',
      ],
    'COMMIT and ROLLBACK outside a transaction do nothing; SQLite reports that no transaction is active.': [
      'stage4/transaction/始めずに ROLLBACK',
      'stage4/transaction/始めずに COMMIT',
    ],
    'WITH RECURSIVE is rejected.': [
      'stage3/with-clause/再帰の WITH',
      'stage3/with-clause/RECURSIVE を書かない再帰の WITH',
      'stage3/with-clause/再帰で数を並べる',
    ],
    'INSERT DEFAULT VALUES stores no value in the columns.': ['stage3/constraint-not-null-default/DEFAULT VALUES'],
    'Conflict clauses (INSERT OR REPLACE, INSERT OR IGNORE, REPLACE INTO, ON CONFLICT) are rejected.': [
      'dialect/sqlite/insert-or/INSERT OR REPLACE（重複）',
      'dialect/sqlite/insert-or/INSERT OR REPLACE（重複なし）',
      'dialect/sqlite/insert-or/INSERT OR REPLACE で省いた列',
      'dialect/sqlite/insert-or/INSERT OR IGNORE',
      'dialect/sqlite/insert-or/REPLACE INTO',
      'dialect/mysql/upsert/REPLACE INTO',
      'dialect/postgresql/on-conflict/ON CONFLICT DO NOTHING',
      'dialect/postgresql/on-conflict/ON CONFLICT DO UPDATE',
      'dialect/postgresql/on-conflict/重複がない ON CONFLICT DO UPDATE',
      'dialect/postgresql/on-conflict/excluded の大文字',
    ],
    'RETURNING is rejected.': [
      'dialect/postgresql/returning/INSERT の RETURNING',
      'dialect/postgresql/returning/UPDATE の RETURNING',
      'dialect/postgresql/returning/DELETE の RETURNING',
      'dialect/postgresql/returning/当てはまる行がない RETURNING',
    ],
    'ORDER BY and LIMIT on UPDATE and DELETE are rejected.': [
      'dialect/mysql/limit-comma/UPDATE の ORDER BY と LIMIT',
      'dialect/mysql/limit-comma/DELETE の ORDER BY と LIMIT',
    ],
    'ORDER BY inside an aggregate call is rejected.': [
      'dialect/mysql/group-concat/GROUP_CONCAT（ORDER BY つき）',
      'dialect/mysql/group-concat/GROUP_CONCAT と DISTINCT',
      'dialect/mysql/group-concat/数の GROUP_CONCAT',
      'dialect/postgresql/string-agg/STRING_AGG（ORDER BY つき）',
    ],
    'FILTER is rejected in the SQLite grammar, which wraps the condition in a where_clause node.': [
      'dialect/postgresql/boolean/真偽値を数える',
      'dialect/postgresql/filter-clause/COUNT の FILTER',
      'dialect/postgresql/filter-clause/SUM の FILTER',
    ],
    'Result cells are JavaScript numbers, which cannot hold 9223372036854775807 exactly.': [
      'stage1/literals/大きな整数',
    ],
    'BLOB values are not modelled.': ['dialect/sqlite/string-functions/hex と length（バイト）'],
    'A negative scale in a type name, as Oracle writes NUMBER(5, -2), is rejected.': [
      'dialect/oracle/data-types/NUMBER の負の桁',
    ],
  },
};

const recordedValue = z.union([z.null(), z.object({ type: z.string(), value: z.string() })]);
const recordedTable = z.object({
  columns: z.array(z.object({ name: z.string() })),
  rows: z.array(z.array(recordedValue)),
});
const recordedQuery = z.object({
  name: z.string(),
  sql: z.string(),
  ordered: z.boolean(),
  result: recordedTable.optional(),
  error: z.object({ statement: z.number() }).optional(),
  tables: z.array(recordedTable.extend({ name: z.string() })).optional(),
});
const fixture = z.object({ setup: z.string(), queries: z.array(recordedQuery) });

type RecordedQuery = z.infer<typeof recordedQuery>;

/** An outcome in a form where equal outcomes are equal strings, by the rules the recorded results are compared by. */
interface Outcome {
  error?: number;
  result?: string;
  tables?: string[];
}

for (const dialect of readdirSync(FIXTURES_DIR).toSorted() as SqlDialectName[]) {
  describe(dialect, () => {
    for (const file of fixtureFiles(path.join(FIXTURES_DIR, dialect))) {
      const caseName = path.relative(path.join(FIXTURES_DIR, dialect), file).replace(/\.json$/, '');
      const { setup, queries } = fixture.parse(JSON.parse(readFileSync(file, 'utf8')));
      describe(caseName, () => {
        for (const recorded of queries) {
          const unsupported = Object.values(UNSUPPORTED[dialect] ?? {}).some((queries) =>
            queries.includes(`${caseName}/${recorded.name}`)
          );
          (unsupported ? test.fails : test)(recorded.name, async () => {
            const interpreter = await loadSqlInterpreter(dialect);
            const execution = interpreter.execute(setup, recorded.sql);
            expect(outcomeOf(execution, recorded)).toEqual(recordedOutcome(recorded));
          });
        }
      });
    }
  });
}

function fixtureFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true })
    .toSorted((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) =>
      entry.isDirectory() ? fixtureFiles(path.join(directory, entry.name)) : [path.join(directory, entry.name)]
    );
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
  if (recorded.result) {
    outcome.result = tableKey(
      { columns: columnNames(recorded.result), rows: recorded.result.rows },
      recorded.ordered,
      recordedValueKey
    );
  }
  if (recorded.tables) {
    outcome.tables = recorded.tables
      .map(
        (table) =>
          `${table.name.toLowerCase()}=${tableKey({ columns: columnNames(table), rows: table.rows }, false, recordedValueKey)}`
      )
      .toSorted();
  }
  return outcome;
}

function columnNames(table: z.infer<typeof recordedTable>): string[] {
  return table.columns.map((column) => column.name);
}

function tableKey<Cell>(
  table: { columns: string[]; rows: Cell[][] },
  ordered: boolean,
  key: (cell: Cell) => string
): string {
  const rows = table.rows.map((row) => row.map(key).join(' | '));
  if (!ordered) rows.sort();
  return `${JSON.stringify(table.columns)}: ${rows.join(' / ')}`;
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
