import { expect, test } from 'vitest';

import { standardDialect } from '../../src/sql/dialect';
import { createSqlInterpreter } from '../../src/sql/execute';
import { sqliteDialect } from '../../src/sql/sqlite/dialect';

const viewChain = (count: number): string =>
  Array.from({ length: count }, (_, index) =>
    index === 0 ? 'CREATE VIEW v0 AS SELECT a FROM t;' : `CREATE VIEW v${index} AS SELECT a FROM v${index - 1};`
  ).join(' ');

const windowChain = (count: number): string =>
  Array.from({ length: count }, (_, index) =>
    index === 0 ? 'w0 AS (ORDER BY a)' : `w${index} AS (w${index - 1})`
  ).join(', ');

// Inputs that crashed the runtime or ran past its limits, each of which must end as an outcome of the run.
test.each([
  {
    name: 'text that doubles in a recursive query',
    query:
      "WITH RECURSIVE r(s, i) AS (SELECT 'abcdefghij', 0 UNION ALL SELECT s || s, i + 1 FROM r WHERE i < 40) SELECT COUNT(*) FROM r",
    outcome: { kind: 'limitExceeded', limit: 'storage' },
  },
  {
    name: 'a CHAR length beyond the string limit',
    query: 'SELECT CAST(a AS CHAR(999999999999999)) FROM t',
    outcome: { kind: 'limitExceeded', limit: 'storage' },
  },
  {
    name: 'an NTH_VALUE position below 1',
    query: 'SELECT NTH_VALUE(a, 0) OVER (ORDER BY a ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING) FROM t',
    outcome: { kind: 'error', error: { message: 'NTH_VALUE の 2 番目の引数は 1 以上にしてください。' } },
  },
  {
    name: 'ROUND to more places than decimal.js takes',
    query: 'SELECT ROUND(1.5, 2147483648), ROUND(0, -99999999999999999999)',
    outcome: { kind: 'executed' },
  },
  {
    name: 'a DECIMAL scale beyond decimal.js',
    query: 'SELECT CAST(1 AS DECIMAL(5, 999999999999999))',
    outcome: { kind: 'error' },
  },
  {
    name: 'a type argument that is not a whole number',
    query: 'SELECT CAST(1.25 AS DECIMAL(5, 1.5))',
    outcome: { kind: 'error', error: { message: '型の引数「1.5」には整数を書いてください。' } },
  },
  {
    name: 'a date beyond JavaScript dates',
    query: "SELECT DATE '2024-01-31' + 100000000000",
    outcome: { kind: 'error', error: { message: '日付が範囲の外です。' } },
  },
  {
    name: 'a float that overflows',
    query: 'SELECT SIGN(EXP(1000) - EXP(1000))',
    outcome: { kind: 'error', error: { message: '数値が大きすぎて扱えません。' } },
  },
  {
    name: 'an integer beyond a double in a result cell',
    query: `SELECT ${'9'.repeat(400)}`,
    outcome: { kind: 'executed' },
  },
  {
    name: 'a view redefined to read itself',
    query: 'CREATE VIEW v AS SELECT * FROM t; CREATE OR REPLACE VIEW v AS SELECT * FROM v; SELECT * FROM v',
    outcome: { kind: 'error', error: { message: 'ビュー「v」が自分自身を読んでいます。' } },
  },
  {
    name: 'a window that refers to itself',
    query: 'SELECT SUM(a) OVER w FROM t WINDOW w AS (w)',
    outcome: { kind: 'error', error: { message: 'ウィンドウ「w」が自分自身を参照しています。' } },
  },
  {
    name: 'a chain of windows deeper than the host stack',
    query: `SELECT ROW_NUMBER() OVER w49999 FROM t WINDOW ${windowChain(50_000)}`,
    outcome: { kind: 'error', error: { message: '入れ子や再帰が深すぎて、実行できません。' } },
  },
  {
    name: 'LIKE with several % over long text',
    query: `SELECT COUNT(*) FROM (SELECT '${'a'.repeat(3000)}' AS s) x WHERE s LIKE '%a%a%a%a%b'`,
    outcome: { kind: 'executed' },
  },
  {
    name: 'deeply nested scalar subqueries in arithmetic',
    query: `SELECT ${'1 + (SELECT '.repeat(30)}1${')'.repeat(30)}`,
    outcome: { kind: 'executed' },
  },
  {
    name: 'an IN subquery over many rows',
    query:
      'WITH RECURSIVE r(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM r WHERE n < 30000) SELECT n FROM r WHERE n IN (SELECT n FROM r)',
    outcome: { kind: 'limitExceeded' },
  },
  {
    name: 'a RANGE window frame over many rows',
    query:
      'WITH RECURSIVE r(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM r WHERE n < 20000) SELECT LAG(n) OVER (ORDER BY n RANGE BETWEEN 0 PRECEDING AND CURRENT ROW) FROM r',
    outcome: { kind: 'limitExceeded' },
  },
  {
    name: 'a long chain of views',
    query: `${viewChain(3000)} SELECT a FROM v2999`,
    outcome: { kind: 'limitExceeded' },
  },
])('the runtime ends $name as an outcome', async ({ query, outcome }) => {
  const interpreter = await createSqlInterpreter(standardDialect('postgresql'));
  expect(interpreter.execute('CREATE TABLE t (a INTEGER); INSERT INTO t VALUES (1);', query)).toMatchObject(outcome);
});

test('the oracle grammar rejects a numeric literal with a type suffix', async () => {
  const interpreter = await createSqlInterpreter(standardDialect('oracle'));
  expect(interpreter.execute('', 'SELECT 1.5f')).toMatchObject({
    kind: 'error',
    error: { message: '「1.5f」は、この採点環境では使えません。' },
  });
});

test.each([
  {
    name: 'a GLOB set whose range is reversed',
    query: "SELECT 'a' GLOB '[z-a]', 'b' GLOB '[9-0]*'",
    outcome: { kind: 'executed' },
  },
  {
    name: 'GLOB with several * over long text',
    query: `SELECT '${'a'.repeat(3000)}' GLOB '*a*a*a*a*b'`,
    outcome: { kind: 'executed' },
  },
  {
    name: 'a printf width and precision beyond the string limit',
    query: "SELECT printf('%99999999999999d', 1), printf('%.99999999999999d', 1)",
    outcome: { kind: 'limitExceeded', limit: 'storage' },
  },
  {
    name: 'a month shift past the host dates',
    query: "SELECT unixepoch('2024-01-15', '+99999999 months')",
    outcome: { kind: 'executed' },
  },
])('the SQLite runtime ends $name as an outcome', async ({ query, outcome }) => {
  const interpreter = await createSqlInterpreter(sqliteDialect());
  expect(interpreter.execute('', query)).toMatchObject(outcome);
});
