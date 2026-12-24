import { describe, expect, test } from 'vitest';

import { SQL_GRAMMARS, standardDialect } from '../../src/sql/dialect';
import { createSqlInterpreter } from '../../src/sql/execute';
import { loadSqlParser, parseSql } from '../../src/sql/parse';

/** The tree without where its parts lie, which differs between grammars that spell the same SQL alike. */
async function treeOf(grammar: (typeof SQL_GRAMMARS)[number], source: string): Promise<string> {
  const statements = parseSql(await loadSqlParser(grammar), standardDialect(grammar), source);
  return JSON.stringify(statements, (key, value: unknown) =>
    key === 'start' || key === 'end' || key === 'nameSpan' || key === 'span'
      ? undefined
      : typeof value === 'bigint'
        ? `${value}n`
        : value
  );
}

// SQL that all four databases accept, which each grammar reads into differently shaped nodes.
const SOURCES = [
  `CREATE TABLE emp (
  id INTEGER PRIMARY KEY,
  name VARCHAR(20) NOT NULL UNIQUE,
  dept_id INTEGER REFERENCES dept (id) ON DELETE CASCADE,
  salary DECIMAL(10, 2) DEFAULT 0 CHECK (salary >= 0),
  CONSTRAINT fk_dept FOREIGN KEY (dept_id) REFERENCES dept (id),
  UNIQUE (name, dept_id)
);`,
  "INSERT INTO emp (id, name) VALUES (1, 'it''s'), (2, NULL);",
  "UPDATE emp SET name = 'x', salary = salary + 1 WHERE id = 1;",
  'DELETE FROM emp WHERE id NOT IN (SELECT id FROM dept) AND salary IS NOT NULL;',
  `SELECT DISTINCT e.name, d.name AS dept, COUNT(*), SUM(DISTINCT e.salary)
FROM emp e INNER JOIN dept d ON e.dept_id = d.id LEFT OUTER JOIN x USING (id) CROSS JOIN y, z
WHERE e.name LIKE 'a%' AND e.id BETWEEN 1 AND 3 AND EXISTS (SELECT 1 FROM w WHERE w.id = e.id)
GROUP BY e.name, d.name HAVING COUNT(*) > 1 ORDER BY 2 DESC, e.name;`,
  `SELECT CASE WHEN a = 1 THEN 'x' ELSE 'y' END, CASE a WHEN 1 THEN 2 END, CAST(a AS VARCHAR(10)), a || 'b', -a,
COALESCE(a, 0), (SELECT MAX(b) FROM u) FROM (SELECT 1 AS a FROM t) s;`,
  'SELECT a FROM t UNION ALL SELECT b FROM u UNION SELECT c FROM v ORDER BY 1;',
  'WITH c AS (SELECT a FROM t) SELECT * FROM c;',
  `SELECT a, ROW_NUMBER() OVER (PARTITION BY b ORDER BY c DESC),
SUM(x) OVER (ORDER BY c ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) FROM t;`,
  'CREATE VIEW v AS SELECT a FROM t;',
  'DROP VIEW v;',
  'COMMIT;',
  'ROLLBACK;',
];

describe.each(SOURCES)('%s', (source) => {
  test('reads into the same tree in every grammar', async () => {
    const [first, ...others] = await Promise.all(SQL_GRAMMARS.map((grammar) => treeOf(grammar, source)));
    for (const other of others) expect(other).toBe(first);
  });
});

test.each(SQL_GRAMMARS)(
  'the %s grammar rejects a construct the runtime lacks instead of misreading it',
  async (grammar) => {
    const interpreter = await createSqlInterpreter(standardDialect(grammar));
    const execution = interpreter.execute(
      'CREATE TABLE t (a INTEGER);',
      'SELECT a FROM t;\nSELECT a COLLATE x FROM t;'
    );
    expect(execution).toMatchObject({ kind: 'error', error: { part: 'query', statement: 2, row: 1 } });
    expect(execution.kind === 'error' && execution.error.message).toMatch(
      /この採点環境では使えません|書き方に誤りがあります/
    );
  }
);

test.each(
  SQL_GRAMMARS.flatMap((grammar) =>
    [
      'SELECT a FROM t WHERE a = 1 AND',
      'SELECT a FROM t GROUP BY a HAVING',
      'SELECT CASE WHEN a = 1 THEN 1 WHEN THEN 2 END FROM t',
    ].map((query) => [grammar, query] as const)
  )
)('the %s grammar names a missing condition as a condition in %s', async (grammar, query) => {
  const interpreter = await createSqlInterpreter(standardDialect(grammar));
  const execution = interpreter.execute('CREATE TABLE t (a INTEGER);', query);
  expect(execution).toMatchObject({ kind: 'error', error: { message: '「条件」が足りません。' } });
});
