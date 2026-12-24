import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

import { migrate } from 'drizzle-orm/node-sqlite/migrator';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';

import { sqlSubmissions, users } from '../../db/schema';
import type { db as databaseClient } from '../../src/infrastructures/database';
import type { backendRouter as BackendRouter } from '../../src/infrastructures/trpcBackend/routers';
import type { SqlSubmission } from '../../src/problems/sql/submission';

const auth = vi.hoisted(() => ({ userId: 'student' }));
vi.mock('../../src/utils/sessionOnNode', () => ({
  getSessionOnNode: async () => ({ superTokensUserId: auth.userId }),
}));

let directory: string;
let db: typeof databaseClient;
let caller: ReturnType<typeof BackendRouter.createCaller>;

beforeAll(async () => {
  mkdirSync('.tmp', { recursive: true });
  directory = mkdtempSync(resolve('.tmp/sql-submissions-'));
  vi.stubEnv('DATABASE_URL', `file:${directory}/test.sqlite3`);
  ({ db } = await import('../../src/infrastructures/database'));
  migrate(db, { migrationsFolder: 'drizzle' });
  const { backendRouter } = await import('../../src/infrastructures/trpcBackend/routers');
  caller = backendRouter.createCaller({
    req: new Request('http://localhost', { headers: { Cookie: 'sAccessToken=test' } }),
    resHeaders: new Headers(),
    info: {} as never,
  });
});

beforeEach(() => {
  auth.userId = 'student';
  db.delete(sqlSubmissions).run();
  db.delete(users).run();
  db.insert(users)
    .values([
      { id: 'student', displayName: 'Student' },
      { id: 'other', displayName: 'Other' },
    ])
    .run();
});

afterAll(() => {
  db?.$client.close();
  if (directory) rmSync(directory, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

const problemSetId = 'postgresql';

test('counts a problem as solved after its correct answer or its correct last step, for its learner only', async () => {
  const submit = (problemId: string, submission: SqlSubmission): Promise<void> =>
    caller.submitSqlProblem({ problemSetId, problemId, submission });
  await submit('select-name-price', { mode: 'answer', answer: 'SELECT name FROM products;', verdict: 'incorrect' });
  await submit('having-sum', { mode: 'step', stepIndex: 0, stepClause: 'groupBy', verdict: 'correct', last: false });
  await submit('having-sum', { mode: 'step', stepIndex: 2, stepClause: 'select', verdict: 'incorrect', last: true });
  expect(await caller.solvedSqlProblemIds({ problemSetId })).toEqual([]);

  await submit('select-name-price', {
    mode: 'answer',
    answer: 'SELECT name, price FROM products;',
    verdict: 'correct',
  });
  await submit('having-sum', { mode: 'step', stepIndex: 2, stepClause: 'select', verdict: 'correct', last: true });
  const solved = await caller.solvedSqlProblemIds({ problemSetId });
  expect(solved.toSorted()).toEqual(['having-sum', 'select-name-price']);
  expect(db.select().from(sqlSubmissions).all()).toHaveLength(5);

  auth.userId = 'other';
  expect(await caller.solvedSqlProblemIds({ problemSetId })).toEqual([]);
});

test('rejects problems outside the problem set', async () => {
  const submission = { mode: 'answer', answer: 'SELECT 1;', verdict: 'correct' } as const;
  await expect(caller.submitSqlProblem({ problemSetId, problemId: 'no-such-problem', submission })).rejects.toThrow();
  await expect(
    caller.submitSqlProblem({ problemSetId: 'mysql', problemId: 'select-name-price', submission })
  ).rejects.toThrow();
  expect(db.select().from(sqlSubmissions).all()).toEqual([]);
});
