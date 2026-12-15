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
import type { sourcesById } from '../../src/problems/courses/mainEntries';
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
/** What a current page adds to its blank and bug repair Start and Next requests. */
const generating = { generatesInBrowser: true } as const;
let directory: string;
let db: typeof databaseClient;
let caller: ReturnType<BackendRouter['createCaller']>;
let candidates: { fillInBlank: string[]; bugFix: string[] };
let sources: typeof sourcesById;
let originalSource: ReturnType<typeof sources.get>;

function offerGenerated(...ids: string[]): void {
  candidates.fillInBlank = ids;
  candidates.bugFix = ids;
}

async function loadCatalog(): Promise<void> {
  const catalog = await import('../../src/problems/courses/mainEntries');
  candidates = catalog.getLecture(location.courseId, location.lectureId)!.challenge;
  sources = catalog.sourcesById;
  originalSource = sources.get('test1');
}

async function start(input: Parameters<typeof caller.startExercise>[0]): Promise<unknown> {
  return await finishGeneration(caller.startExercise, { ...generating, ...input });
}

async function next(input: Parameters<typeof caller.nextExercise>[0]): Promise<unknown> {
  return await finishGeneration(caller.nextExercise, { ...generating, ...input });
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
  await loadCatalog();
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
  offerGenerated('test1');
});
afterEach(() => {
  if (originalSource) sources.set('test1', originalSource);
});
afterAll(() => {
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
    await loadCatalog();
    offerGenerated();
    sources.delete('test1');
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
  db.$client
    .prepare("INSERT INTO ExerciseSubmission (sessionId, status, code) VALUES (?, 'incorrect', 'earlier answer')")
    .run(old.id);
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
  expect(db.$client.prepare('SELECT sessionId, status, code FROM ExerciseSubmission').all()).toEqual([
    { sessionId: old.id, status: 'incorrect', code: 'earlier answer' },
  ]);
});

test('unsuccessful source is skipped and complete exhaustion inserts no session', async () => {
  offerGenerated('test3');
  expect(await start({ ...location, problemFormat: 'fillInBlank' })).toEqual({ status: 'noProblems' });
  expect(db.$client.prepare('SELECT * FROM ExerciseSession').all()).toHaveLength(0);
  offerGenerated('test3', 'test1');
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
  offerGenerated();
  sources.delete('test1');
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

test('preparing a challenge writes no row and parallel confirmations return one session', async () => {
  const input = { ...location, problemFormat: 'bugFix' as const };
  expect(await caller.startExercise({ ...generating, ...input })).toMatchObject({ status: 'generate' });
  expect(db.$client.prepare('SELECT id FROM ExerciseSession').all()).toEqual([]);
  const [first, second] = await Promise.all([start(input), start(input)]);
  expect(first).toEqual(second);
  expect(db.$client.prepare('SELECT id FROM ExerciseSession').all()).toHaveLength(1);
});

test('confirmation checks the user again and Next checks whether the predecessor was ended', async () => {
  const input = { ...location, problemFormat: 'fillInBlank' as const };
  const offer = await caller.startExercise({ ...generating, ...input });
  if (!('status' in offer) || offer.status !== 'generate') throw new Error('Expected a new offer');
  const { generateConfirmation } = await import('../../src/problems/generation/confirm');
  const confirmation = await generateConfirmation(offer);
  auth.userId = 'other';
  await expect(caller.startExercise({ ...generating, ...input, confirmation })).rejects.toMatchObject({
    code: 'CONFLICT',
  });
  expect(db.$client.prepare('SELECT id FROM ExerciseSession').all()).toEqual([]);
  auth.userId = 'generated-student';
  const first = displaySchema.parse(await caller.startExercise({ ...generating, ...input, confirmation }));
  const previous = { ...input, sessionId: first.sessionId };
  await caller.submitExercise({ ...previous, code: 'class Main {}', status: 'correct' });
  const successorOffer = await caller.nextExercise({ ...generating, ...previous });
  if (!('status' in successorOffer) || successorOffer.status !== 'generate')
    throw new Error('Expected a successor offer');
  await caller.endExercise(previous);
  await expect(
    caller.nextExercise({ ...generating, ...previous, confirmation: await generateConfirmation(successorOffer) })
  ).rejects.toMatchObject({ code: 'CONFLICT' });
  expect(db.$client.prepare('SELECT id FROM ExerciseSession').all()).toEqual([{ id: first.sessionId }]);
});

test('C++ challenges retain the regular trace position and each generated target', async () => {
  const chapter = { courseId: 'cppBasics', lectureId: 'movement' };
  const regular = { ...chapter, problemFormat: 'regular', tracesInBrowser: true } as const;
  const first = await caller.startExercise(regular);
  if (!('sessionId' in first)) throw new Error('Missing regular challenge');
  await caller.switchRegularExerciseToStep({ ...chapter, sessionId: first.sessionId });
  expect(await caller.startExercise(regular)).toMatchObject({
    sessionId: first.sessionId,
    traceItemIndex: 1,
    problemType: 'step',
  });
  for (const problemFormat of ['fillInBlank', 'bugFix'] as const) {
    const input = { ...chapter, problemFormat, ...generating };
    const saved = displaySchema.parse(await start(input));
    expect(await caller.startExercise(input)).toEqual(saved);
  }
});

test('C++ main exercises reopen at the saved trace step or with the admitted target', async () => {
  const { getLecture, getMainEntry } = await import('../../src/problems/problemData');
  const { instantiateMainExercise } = await import('../../src/problems/generation/instantiate');
  const { default: route } =
    await import('../../src/app/(withAuth)/courses/[courseId]/lectures/[lectureId]/problems/[problemId]/page');
  const chapter = { courseId: 'cppBasics', lectureId: 'movement' };
  const entries = getLecture(chapter.courseId, chapter.lectureId)!.main.map((id) =>
    getMainEntry(chapter.courseId, chapter.lectureId, id)!
  );
  const page = route as unknown as (params: typeof chapter & { problemId: string }) => Promise<unknown>;
  const schema = z.object({
    props: z.object({
      initialProblemSession: z.object({
        id: z.number(),
        problemVariablesSeed: z.string(),
        traceItemIndex: z.number(),
        generatedProblem: z.string().nullable(),
      }),
    }),
  });
  for (const format of ['regular', 'fillInBlank', 'bugFix'] as const) {
    const entry = entries.find((item) => item.format === format)!;
    const params = { ...chapter, problemId: entry.id };
    const saved = schema.parse(await page(params)).props.initialProblemSession;
    expect(saved.problemVariablesSeed).toBe(entry.seed);
    if (format === 'regular') {
      await caller.updateProblemSession({ id: saved.id, problemType: 'step', traceItemIndex: 2 });
      const resumed = schema.parse(await page(params)).props.initialProblemSession;
      expect(resumed).toMatchObject({ id: saved.id, traceItemIndex: 2 });
    } else {
      const snapshot = await instantiateMainExercise({
        kind: 'main',
        language: entry.language,
        seed: saved.problemVariablesSeed,
        programTemplate: entry.program,
        selectors: entry.selectors,
        format,
      });
      if (!snapshot) throw new Error('Missing C++ target');
      await caller.admitGeneratedProblem({ sessionId: saved.id, problemId: entry.id, problemFormat: format, snapshot });
      const resumed = schema.parse(await page(params)).props.initialProblemSession;
      expect(resumed.id).toBe(saved.id);
      expect(JSON.parse(resumed.generatedProblem!)).toEqual(snapshot);
    }
  }
});
