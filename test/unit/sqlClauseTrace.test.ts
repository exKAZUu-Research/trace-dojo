import { expect, test } from 'vitest';

import { standardDialect } from '../../src/sql/dialect';
import { createSqlInterpreter, type SqlClauseTable } from '../../src/sql/execute';

const SETUP = `CREATE TABLE shops (id INTEGER PRIMARY KEY, name VARCHAR(10));
CREATE TABLE orders (id INTEGER PRIMARY KEY, shop_id INTEGER, amount INTEGER);
INSERT INTO shops VALUES (1, 'A'), (2, 'B'), (3, 'C');
INSERT INTO orders VALUES (1, 1, 100), (2, 1, 300), (3, 2, 50), (4, 3, 150), (5, 3, 150);`;

async function clausesOf(query: string): Promise<{ clause: string; text: string; rows: unknown[] }[] | undefined> {
  const interpreter = await createSqlInterpreter(standardDialect('postgresql'));
  const execution = interpreter.execute(SETUP, query, { traceClauses: true });
  if (execution.kind !== 'executed') throw new Error(JSON.stringify(execution));
  return execution.clauses?.map((table: SqlClauseTable) => ({
    clause: table.clause,
    text: query.slice(table.start, table.end),
    rows: table.rows.map(({ cells, ...marks }) => [cells, marks]),
  }));
}

test('records the table each clause of the last SELECT leaves, keeping the rows a clause drops', async () => {
  const query = `SELECT 1;
SELECT s.name, COUNT(*) AS n FROM orders o JOIN shops s ON o.shop_id = s.id
WHERE o.amount >= 100 GROUP BY s.name HAVING SUM(o.amount) > 300
ORDER BY n DESC FETCH FIRST 1 ROWS ONLY;`;
  const joined = [
    [1, 1, 100, 1, 'A'],
    [2, 1, 300, 1, 'A'],
    [3, 2, 50, 2, 'B'],
    [4, 3, 150, 3, 'C'],
    [5, 3, 150, 3, 'C'],
  ];
  expect(await clausesOf(query)).toEqual([
    { clause: 'from', text: 'FROM orders o JOIN shops s ON o.shop_id = s.id', rows: joined.map((row) => [row, {}]) },
    {
      clause: 'where',
      text: 'WHERE o.amount >= 100',
      rows: joined.map((row) => [row, row[2] === 50 ? { removed: true } : {}]),
    },
    {
      clause: 'groupBy',
      text: 'GROUP BY s.name',
      rows: [
        [joined[0], { group: 0 }],
        [joined[1], { group: 0 }],
        [joined[3], { group: 1 }],
        [joined[4], { group: 1 }],
      ],
    },
    {
      clause: 'having',
      text: 'HAVING SUM(o.amount) > 300',
      rows: [
        [joined[0], { group: 0 }],
        [joined[1], { group: 0 }],
        [joined[3], { group: 1, removed: true }],
        [joined[4], { group: 1, removed: true }],
      ],
    },
    { clause: 'select', text: 'SELECT s.name, COUNT(*) AS n', rows: [[['A', 2], {}]] },
    { clause: 'orderBy', text: 'ORDER BY n DESC', rows: [[['A', 2], {}]] },
    { clause: 'limit', text: 'FETCH FIRST 1 ROWS ONLY', rows: [[['A', 2], {}]] },
  ]);
});

test('records DISTINCT and the outer SELECT alone, not its subquery', async () => {
  const query = 'SELECT DISTINCT amount FROM orders WHERE id IN (SELECT id FROM orders WHERE amount > 100);';
  const clauses = await clausesOf(query);
  expect(clauses?.map(({ clause, text, rows }) => [clause, text, rows.length])).toEqual([
    ['from', 'FROM orders', 5],
    ['where', 'WHERE id IN (SELECT id FROM orders WHERE amount > 100)', 5],
    ['select', 'SELECT DISTINCT amount', 3],
    ['distinct', 'SELECT DISTINCT amount', 3],
  ]);
});

test('records nothing when the last result comes from no single SELECT', async () => {
  expect(await clausesOf('SELECT 1 UNION SELECT 2;')).toBeUndefined();
  expect(await clausesOf("INSERT INTO shops VALUES (9, 'Z');")).toBeUndefined();
});
