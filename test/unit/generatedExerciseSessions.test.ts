/* oxlint-disable unicorn/no-null -- SQLite returns NULL for legacy snapshot columns. */
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { migrate } from 'drizzle-orm/node-sqlite/migrator';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { z } from 'zod';

import { problemSessions, users } from '../../db/schema';
import type { db as databaseClient } from '../../src/infrastructures/database';
import type { BackendRouter } from '../../src/infrastructures/trpcBackend/routers';
import type { finishGeneration as FinishGeneration } from '../helpers/finishGeneration';
let finishGeneration: typeof FinishGeneration;
import type { instantiateProblem as InstantiateProblem } from '../helpers/nodeProblems';
let instantiateProblem: typeof InstantiateProblem;

const auth = vi.hoisted(() => ({ userId: 'generated-student' }));
vi.mock('../../src/utils/sessionOnNode', () => ({
  getSessionOnNode: async () => ({ superTokensUserId: auth.userId }),
}));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('@/app/utils/withAuth', () => ({
  withAuthorizationOnServer:
    (
      page: (props: {
        params: { courseId: string; lectureId: string; problemId: string };
        searchParams: Record<string, never>;
        session: { superTokensUserId: string };
      }) => unknown
    ) =>
    (params: { courseId: string; lectureId: string; problemId: string }) =>
      page({ params, searchParams: {}, session: { superTokensUserId: auth.userId } }),
}));
vi.mock('../../src/app/(withAuth)/courses/[courseId]/lectures/[lectureId]/problems/[problemId]/pageOnClient', () => ({
  ProblemPageOnClient: () => {},
}));

const displaySchema = z
  .object({ sessionId: z.number(), problemId: z.string(), displayProgram: z.string(), completed: z.boolean() })
  .passthrough();
const location = { courseId: 'tuBeginner1', lectureId: 'lecture1' };
let directory: string;
let db: typeof databaseClient;
let caller: ReturnType<BackendRouter['createCaller']>;
let configured: Record<string, string[][]>;
let saved: string[][];
let sources: Record<string, string>;
let originalSource: string;

async function start(input: Parameters<typeof caller.startExercise>[0]): Promise<unknown> {
  return await finishGeneration(caller.startExercise, input);
}

async function next(input: Parameters<typeof caller.nextExercise>[0]): Promise<unknown> {
  return await finishGeneration(caller.nextExercise, input);
}

beforeAll(async () => {
  mkdirSync('.tmp', { recursive: true });
  directory = mkdtempSync(resolve('.tmp/generated-sessions-'));
  vi.stubEnv('DATABASE_URL', `file:${directory}/test.sqlite3`);
  vi.stubEnv(
    'NEXT_PUBLIC_COURSE_ID_TO_LECTURE_IDS_JSON',
    JSON.stringify({ test: ['test'], tuBeginner1: ['lecture1'] })
  );
  ({ finishGeneration } = await import('../helpers/finishGeneration'));
  ({ instantiateProblem } = await import('../helpers/nodeProblems'));
  ({ db } = await import('../../src/infrastructures/database'));
  migrate(db, { migrationsFolder: 'drizzle' });
  const { backendRouter } = await import('../../src/infrastructures/trpcBackend/routers');
  caller = backendRouter.createCaller({
    req: new Request('http://localhost', { headers: { Cookie: 'sAccessToken=test' } }),
    resHeaders: new Headers(),
    info: {} as never,
  });
  const data = await import('../../src/problems/problemData');
  configured = data.courseIdToLectureIndexToExerciseProblemIds;
  saved = configured.tuBeginner1;
  sources = data.problemIdToProgram;
  originalSource = sources.test1;
}, 60_000);
beforeEach(() => {
  db.$client.exec(
    'DELETE FROM ExerciseSubmission; DELETE FROM ExerciseSession; DELETE FROM ProblemSubmission; DELETE FROM ProblemSession; DELETE FROM User'
  );
  db.insert(users)
    .values([
      { id: 'generated-student', displayName: 'Student' },
      { id: 'other', displayName: 'Other' },
    ])
    .run();
  auth.userId = 'generated-student';
  configured.tuBeginner1 = [['test1']];
});
afterEach(() => {
  sources.test1 = originalSource;
});
afterAll(() => {
  if (configured) configured.tuBeginner1 = saved;
  db?.$client.close();
  if (directory) rmSync(directory, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

test.each(['fillInBlank', 'bugFix'] as const)(
  '%s persists a snapshot and resumes and grades after catalog removal',
  async (problemFormat) => {
    const exercise = displaySchema.parse(await start({ ...location, problemFormat }));
    expect(exercise.problemId).toBe('test1');
    for (const key of ['correctProgram', 'answer', 'range', 'starterProgram']) expect(exercise).not.toHaveProperty(key);
    const row = z
      .object({ seed: z.string(), generatedProblem: z.string() })
      .parse(db.$client.prepare('SELECT seed, generatedProblem FROM ExerciseSession').get());
    const model = await instantiateProblem('test1', row.seed)!;
    const source = model.displayProgramTemplate;
    db.$client.close();
    vi.resetModules();
    ({ db } = await import('../../src/infrastructures/database'));
    ({ finishGeneration } = await import('../helpers/finishGeneration'));
    const catalog = await import('../../src/problems/problemData');
    configured = catalog.courseIdToLectureIndexToExerciseProblemIds;
    sources = catalog.problemIdToProgram;
    configured.tuBeginner1 = [[]];
    delete sources.test1;
    const { backendRouter } = await import('../../src/infrastructures/trpcBackend/routers');
    caller = backendRouter.createCaller({
      req: new Request('http://localhost', { headers: { Cookie: 'sAccessToken=test' } }),
      resHeaders: new Headers(),
      info: {} as never,
    });
    const reopened = new DatabaseSync(`${directory}/test.sqlite3`);
    expect(reopened.prepare('SELECT generatedProblem FROM ExerciseSession').get()).toEqual({
      generatedProblem: row.generatedProblem,
    });
    reopened.close();
    expect(await start({ ...location, problemFormat })).toEqual(exercise);
    expect(
      await caller.submitExercise({
        ...location,
        problemFormat,
        sessionId: exercise.sessionId,
        code: source,
        status: 'correct',
      })
    ).toBeUndefined();
    expect(await start({ ...location, problemFormat })).toMatchObject({
      sessionId: exercise.sessionId,
      completed: true,
    });
    auth.userId = 'other';
    await expect(
      caller.submitExercise({
        ...location,
        problemFormat,
        sessionId: exercise.sessionId,
        code: source,
        status: 'correct',
      })
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  }
);

test('retired fixed sessions are retained as history but never regenerated or submitted', async () => {
  db.$client
    .prepare(
      `INSERT INTO ExerciseSession (userId, courseId, lectureId, learningMode, problemFormat, problemId, seed, problemType, traceItemIndex) VALUES (?, 'tuBeginner1', 'lecture1', 'challenge', 'bugFix', 'testTurnBug', 'old', 'bugFix', 0)`
    )
    .run(auth.userId);
  const old = z.object({ id: z.number() }).parse(db.$client.prepare('SELECT id FROM ExerciseSession').get());
  const current = displaySchema.parse(await start({ ...location, problemFormat: 'bugFix' }));
  expect(current.sessionId).not.toBe(old.id);
  await expect(
    caller.submitExercise({
      ...location,
      problemFormat: 'bugFix',
      sessionId: old.id,
      code: 'class Main {}',
      status: 'incorrect',
    })
  ).rejects.toMatchObject({ code: 'CONFLICT' });
  expect(db.$client.prepare('SELECT id FROM ExerciseSession WHERE id = ?').get(old.id)).toEqual({ id: old.id });
  expect(db.$client.prepare('SELECT * FROM ExerciseSubmission').all()).toHaveLength(0);
});

test('unsuccessful source is skipped and complete exhaustion inserts no session', async () => {
  configured.tuBeginner1 = [['exception2']];
  expect(await start({ ...location, problemFormat: 'fillInBlank' })).toEqual({ status: 'noProblems' });
  expect(db.$client.prepare('SELECT * FROM ExerciseSession').all()).toHaveLength(0);
  configured.tuBeginner1 = [['exception2', 'test1']];
  expect(await start({ ...location, problemFormat: 'fillInBlank' })).toMatchObject({
    problemId: 'test1',
  });
});

test.each(['bugFix', 'executionResult', 'fillInBlank'])(
  'retired ordinary identity rejects writes even with stored %s format',
  async (problemType) => {
    const row = db
      .insert(problemSessions)
      .values({
        userId: auth.userId,
        ...location,
        problemId: 'testTurnBug',
        problemVariablesSeed: 'old',
        problemType,
        traceItemIndex: 0,
      })
      .returning()
      .get()!;
    const before = db.$client.prepare('SELECT * FROM ProblemSession').all();
    await expect(
      caller.createFillInBlankSubmission({
        sessionId: row.id,
        code: 'class Main {}',
        elapsedMilliseconds: 1,
        isCorrect: true,
      })
    ).rejects.toThrow();
    await expect(caller.updateProblemSession({ id: row.id, problemType: 'step', traceItemIndex: 1 })).rejects.toThrow();
    await expect(
      caller.createProblemSubmission({
        sessionId: row.id,
        problemType: 'executionResult',
        traceItemIndex: 0,
        isCorrect: true,
        isCompleted: true,
        incrementalElapsedMilliseconds: 1,
      })
    ).rejects.toThrow();
    expect(db.$client.prepare('SELECT * FROM ProblemSession').all()).toEqual(before);
    expect(db.$client.prepare('SELECT * FROM ProblemSubmission').all()).toHaveLength(0);
  }
);

test('Next replays a saved successor after its source is no longer selectable', async () => {
  const format = { ...location, problemFormat: 'fillInBlank' as const };
  const first = displaySchema.parse(await start(format));
  const row = z
    .object({ seed: z.string() })
    .parse(db.$client.prepare('SELECT seed FROM ExerciseSession WHERE id = ?').get(first.sessionId));
  const model = await instantiateProblem('test1', row.seed);
  await caller.submitExercise({
    ...format,
    sessionId: first.sessionId,
    status: 'correct',
    code: model.displayProgramTemplate,
  });
  const second = displaySchema.parse(await next({ ...format, sessionId: first.sessionId }));
  configured.tuBeginner1 = [[]];
  delete sources.test1;
  expect(await next({ ...format, sessionId: first.sessionId })).toEqual(second);
});

test('retired ordinary page rejects before creating a session', async () => {
  const module =
    await import('../../src/app/(withAuth)/courses/[courseId]/lectures/[lectureId]/problems/[problemId]/page');
  const openPage = module.default as unknown as (params: {
    courseId: string;
    lectureId: string;
    problemId: string;
  }) => Promise<unknown>;
  await expect(openPage({ ...location, problemId: 'testTurnBug' })).rejects.toThrow();
  expect(db.$client.prepare('SELECT * FROM ProblemSession').all()).toHaveLength(0);
});

test('restored snapshots resume and grade in the existing session, with dry-run and guarded retries', async () => {
  const { restoreSessions } = await import('../../scripts/legacyExercises/restoreSessions');
  const insert = db.$client.prepare(
    `INSERT INTO ExerciseSession (createdAt,userId,courseId,lectureId,learningMode,problemFormat,problemId,seed,problemType,traceItemIndex) VALUES (?,?,'tuBeginner1','lecture1','challenge','bugFix','legacy','original','bugFix',0)`
  );
  const add = (created: number): number => Number(insert.run(created, auth.userId).lastInsertRowid);
  const now = Date.now();
  const ids = Array.from({ length: 9 }, () => add(now));
  add(now + 1);
  add(now - 1);
  db.$client
    .prepare("INSERT INTO ExerciseSubmission(sessionId,status,code) VALUES (?, 'incorrect', 'earlier answer')")
    .run(ids[8]);
  const submissions = (): Record<string, unknown>[] => db.$client.prepare('SELECT * FROM ExerciseSubmission').all();
  const history = submissions();
  for (const [index, change] of [
    'completedAt=1',
    'endedAt=1',
    "problemFormat='regular'",
    "learningMode='practice'",
    "generatedProblem='preserved'",
    "problemId='unknown'",
  ].entries()) {
    db.$client.prepare(`UPDATE ExerciseSession SET ${change} WHERE id=?`).run(ids[index]);
  }
  const model = await instantiateProblem('test1', 'original')!;
  const snapshot = {
    version: 1 as const,
    displayProgram: 'class Incomplete {',
    finalBoard: model.finalBoard,
    finalTurtles: model.finalTurtles,
  };
  const window = { from: now, until: now + 1 };
  const replay = (rows: readonly { id: number; problemId: string }[]): (typeof snapshot | undefined)[] =>
    rows.map((row) => (row.problemId === 'unknown' ? undefined : snapshot));
  const before = (): Record<string, unknown>[] => db.$client.prepare('SELECT * FROM ExerciseSession ORDER BY id').all();
  const original = before();
  await restoreSessions(db.$client, window, false, replay);
  expect(before()).toEqual(original);
  const report = await restoreSessions(db.$client, window, true, (rows) => {
    db.$client.prepare('UPDATE ExerciseSession SET seed=? WHERE id=?').run('changed', ids[6]);
    return replay(rows);
  });
  expect(report).toContainEqual({ id: ids[6], status: 'conflict' });
  expect(before().slice(0, 6)).toEqual(original.slice(0, 6));
  expect(before().slice(9)).toEqual(original.slice(9));
  expect(before()[6]).toEqual({ ...original[6], seed: 'changed', generatedProblem: null });
  expect(before()[8]).toEqual({ ...original[8], generatedProblem: JSON.stringify(snapshot) });
  expect(submissions()).toEqual(history);
  const again = await restoreSessions(db.$client, window, true, replay);
  expect(again.map((row) => row.id)).not.toContain(ids[8]);
  const resumed = displaySchema.parse(await start({ ...location, problemFormat: 'bugFix' }));
  expect(resumed).toMatchObject({ sessionId: ids[8], displayProgram: snapshot.displayProgram });
  const { gradeFillInBlankCode } = await import('../../src/problems/fillInBlank/grade');
  const { nodeRunner } = await import('../helpers/nodeProblems');
  const verdict = await gradeFillInBlankCode(nodeRunner, snapshot, model.displayProgramTemplate);
  if (verdict.status !== 'correct') throw new Error('The original answer did not reach the restored target');
  expect(
    await caller.submitExercise({
      ...location,
      problemFormat: 'bugFix',
      sessionId: resumed.sessionId,
      code: model.displayProgramTemplate,
      status: verdict.status,
    })
  ).toBeUndefined();
});

test('preparing a challenge writes no row and parallel confirmations return one session', async () => {
  const input = { ...location, problemFormat: 'bugFix' as const };
  expect(await caller.startExercise(input)).toMatchObject({ status: 'generate' });
  expect(db.$client.prepare('SELECT id FROM ExerciseSession').all()).toEqual([]);
  const [first, second] = await Promise.all([start(input), start(input)]);
  expect(first).toEqual(second);
  expect(db.$client.prepare('SELECT id FROM ExerciseSession').all()).toHaveLength(1);
});

test('confirmation checks the user again and Next checks whether the predecessor was ended', async () => {
  const input = { ...location, problemFormat: 'fillInBlank' as const };
  const offer = await caller.startExercise(input);
  if (!('status' in offer) || offer.status !== 'generate') throw new Error('Expected a new offer');
  const { generateConfirmation } = await import('../../src/problems/generation/confirm');
  const confirmation = generateConfirmation(offer)!;
  auth.userId = 'other';
  await expect(caller.startExercise({ ...input, confirmation })).rejects.toMatchObject({ code: 'CONFLICT' });
  expect(db.$client.prepare('SELECT id FROM ExerciseSession').all()).toEqual([]);
  auth.userId = 'generated-student';
  const first = displaySchema.parse(await caller.startExercise({ ...input, confirmation }));
  const previous = { ...input, sessionId: first.sessionId };
  await caller.submitExercise({ ...previous, code: 'class Main {}', status: 'correct' });
  const successorOffer = await caller.nextExercise(previous);
  if (!('status' in successorOffer) || successorOffer.status !== 'generate')
    throw new Error('Expected a successor offer');
  await caller.endExercise(previous);
  await expect(
    caller.nextExercise({ ...previous, confirmation: generateConfirmation(successorOffer) })
  ).rejects.toMatchObject({ code: 'CONFLICT' });
  expect(db.$client.prepare('SELECT id FROM ExerciseSession').all()).toEqual([{ id: first.sessionId }]);
});
