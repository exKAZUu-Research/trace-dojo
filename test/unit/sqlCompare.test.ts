import { expect, test } from 'vitest';

import { resultsMatch } from '../../src/sql/compare';
import { standardDialect } from '../../src/sql/dialect';
import { createSqlInterpreter, type SqlResultTable } from '../../src/sql/execute';

async function resultOf(query: string): Promise<SqlResultTable | undefined> {
  const interpreter = await createSqlInterpreter(standardDialect('postgresql'));
  const execution = interpreter.execute('CREATE TABLE t (a INTEGER); INSERT INTO t VALUES (3), (1), (2);', query);
  return execution.kind === 'executed' ? execution.result : undefined;
}

test('a model answer that orders its rows inside parentheses grades the row order', async () => {
  const expected = await resultOf('(SELECT a FROM t ORDER BY a)');
  const unordered = await resultOf('SELECT a FROM t');
  const ordered = await resultOf('SELECT a FROM t ORDER BY a');
  if (!expected || !unordered || !ordered) throw new Error('A query did not return a result.');
  expect(resultsMatch(expected, unordered)).toBe(false);
  expect(resultsMatch(expected, ordered)).toBe(true);
});
