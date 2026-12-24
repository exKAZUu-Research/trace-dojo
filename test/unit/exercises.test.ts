/* oxlint-disable unicorn/no-null -- SQLite returns SQL NULL for absent legacy/source fields. */
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { ChakraProvider } from '@chakra-ui/react';
import { createTRPCUntypedClient, httpLink, type TRPCUntypedClient } from '@trpc/client';
import { fetchRequestHandler } from '@trpc/server/adapters/fetch';
import { migrate } from 'drizzle-orm/node-sqlite/migrator';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import superjson from 'superjson';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { z } from 'zod';

import { problemSessions, problemSubmissions, users } from '../../db/schema';
import type { db as databaseClient } from '../../src/infrastructures/database';
import type { BackendRouter } from '../../src/infrastructures/trpcBackend/routers';
import type { ConfiguredLectureIds } from '../../src/problems/courses/manifest';
import type * as Registry from '../../src/problems/courses/registeredCourses';
import { fillBlanks, removeBlankMarkers } from '../../src/problems/fillInBlank/blanks';
import type { FillInBlankVerdict } from '../../src/problems/fillInBlank/grade';
import { placeholderSeed } from '../../src/problems/generation/instantiate';
import { blankPrograms } from '../fixtures/blankPrograms';
import type { instantiateProblem as instantiateProblemType } from '../helpers/blankProblem';
import type { StoredProblem } from '../helpers/browserSide';

const auth = vi.hoisted(() => ({ userId: 'student' }));
vi.mock('../../src/utils/sessionOnNode', () => ({
  getSessionOnNode: async () => ({ superTokensUserId: auth.userId }),
}));
vi.mock('../../src/app/utils/withAuth', () => ({
  withAuthorizationOnServer:
    (page: (props: object) => Promise<ReactNode>) =>
    async ({ params, searchParams }: { params: Promise<object>; searchParams?: Promise<object> }) =>
      page({
        params: await params,
        session: { superTokensUserId: auth.userId },
        searchParams: (await searchParams) ?? {},
      }),
}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
  useParams: () => ({ courseId: 'test', lectureId: 'test' }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock('../../src/app/(withAuth)/courses/[courseId]/lectures/[lectureId]/problems/[problemId]/pageOnClient', () => ({
  ProblemPageOnClient: () => {},
}));
vi.mock('../../src/contexts/AuthContext', () => ({
  useAuthContextSelector: (selector: (value: { currentUserId: string }) => unknown) =>
    selector({ currentUserId: auth.userId }),
}));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('../../src/problems/courses/registeredCourses', async (original) => {
  const { bindCourses } = await original<typeof Registry>();
  const { blankPrograms } = await import('../fixtures/blankPrograms');
  const extras = Object.fromEntries(
    Object.entries(blankPrograms).map(([id, source]) => [
      id,
      {
        title: id,
        program: removeBlankMarkers(source).trim(),
        generation: {
          fillInBlank: [
            { selector: 'for' },
            { selector: 'call' },
            { selector: 'literal' },
            { selector: 'variableDeclaration' },
          ],
          bugFix: [{ selector: id === 'multiObject1Blank' ? 'construction' : 'literal' }],
        },
      },
    ])
  );
  const practiceExtras = {
    practiceGenerated1: { ...extras.fillInBlank1, title: 'practiceGenerated1' },
    practiceGenerated2: { ...extras.fillInBlank2, title: 'practiceGenerated2' },
  };
  return {
    bindCourses: (config: ConfiguredLectureIds) =>
      bindCourses(config).map((course) => {
        if (course.id !== 'test') return course;
        const [lecture] = course.lectures;
        return {
          ...course,
          lectures: [
            {
              ...lecture,
              problems: { ...lecture.problems, ...extras, ...practiceExtras },
              main: lecture.main.slice(0, 1),
              practice: {
                ...lecture.practice,
                fillInBlank: ['practiceGenerated1', 'practiceGenerated2'],
                bugFix: ['practiceGenerated1', 'practiceGenerated2'],
              },
            },
            {
              id: config.test?.[1],
              problems: { other: extras.fillInBlank1 },
              main: [],
              challenge: { fillInBlank: ['other'] },
            },
          ],
        };
      }),
  };
});
interface Location {
  courseId: string;
  lectureId: string;
}
type Submission = Location & { sessionId: number; code: string };
const exerciseSchema = z
  .object({
    sessionId: z.number(),
    problemId: z.string(),
    displayProgram: z.string(),
    completed: z.boolean(),
  })
  .passthrough();
type Exercise = z.infer<typeof exerciseSchema>;
let directory: string;
let sqlite: DatabaseSync;
let db: typeof databaseClient;
type ServerCaller = ReturnType<BackendRouter['createCaller']>;
/** Calls procedures as the pages do: see `withBrowserSide`. */
type BrowserSideCaller = Omit<ServerCaller, 'submitExercise'> & {
  submitExercise: (
    input: Omit<Parameters<ServerCaller['submitExercise']>[0], 'status'> & { status?: 'correct' | 'incorrect' }
  ) => Promise<FillInBlankVerdict>;
};
let caller: BrowserSideCaller;
let serverCaller: Record<string, (input: object) => Promise<unknown>>;
let runtimeCaller: { mutation: (procedure: string, input: object) => Promise<unknown> };
let instantiateProblem: typeof instantiateProblemType;
let challenge: { regular: string[]; fillInBlank: string[]; bugFix: string[] };
let practice: { regular: string[]; fillInBlank: string[]; bugFix: string[] };
let defaultPracticeRegular: string[];
let practiceBank: string[];
let beginner1Challenge: { regular: string[]; fillInBlank: string[]; bugFix: string[] };
let defaultBeginner1Regular: string[];

function offerGenerated(...ids: string[]): void {
  challenge.fillInBlank = ids;
  challenge.bugFix = ids;
}

beforeAll(async () => {
  mkdirSync('.tmp', { recursive: true });
  directory = mkdtempSync(resolve('.tmp/exercises-'));
  const path = `${directory}/test.sqlite3`;
  sqlite = new DatabaseSync(path);
  vi.stubEnv('DATABASE_URL', `file:${path}`);
  vi.stubEnv(
    'NEXT_PUBLIC_COURSE_ID_TO_LECTURE_IDS_JSON',
    JSON.stringify({ test: ['test', 'other'], tuBeginner1: ['lecture1', 'test'], tuBeginner2: ['lecture1'] })
  );
  ({ instantiateProblem } = await import('../helpers/blankProblem'));
  const { withBrowserSide } = await import('../helpers/browserSide');
  ({ db } = await import('../../src/infrastructures/database'));
  migrate(db, { migrationsFolder: 'drizzle' });
  const { backendRouter } = await import('../../src/infrastructures/trpcBackend/routers');
  const runtimeClient: TRPCUntypedClient<BackendRouter> = createTRPCUntypedClient<BackendRouter>({
    links: [
      httpLink({
        url: 'http://localhost/api/trpc',
        transformer: superjson,
        headers: { Cookie: 'sAccessToken=test' },
        fetch: async (url, options) =>
          fetchRequestHandler({
            endpoint: '/api/trpc',
            req: new Request(url, options),
            router: backendRouter,
            createContext: (context) => context,
          }),
      }),
    ],
  });
  runtimeCaller = {
    mutation: withBrowserSide((procedure, input) => runtimeClient.mutation(procedure, input), findStoredProblem),
  };
  serverCaller = backendRouter.createCaller({
    req: new Request('http://localhost', { headers: { Cookie: 'sAccessToken=test' } }),
    resHeaders: new Headers(),
    info: {} as never,
  }) as unknown as typeof serverCaller;
  const invoke = withBrowserSide((procedure, input) => serverCaller[procedure](input), findStoredProblem);
  caller = new Proxy(
    {},
    { get: (_, procedure: string) => (input: Record<string, unknown>) => invoke(procedure, input) }
  ) as BrowserSideCaller;
  const problemData = await import('../../src/problems/problemData');
  challenge = problemData.getLecture('test', 'test')!.challenge;
  practice = problemData.getLecture('test', 'test')!.practice;
  defaultPracticeRegular = [...practice.regular];
  practiceBank = practice.regular;
  beginner1Challenge = problemData.getLecture('tuBeginner1', 'lecture1')!.challenge;
  defaultBeginner1Regular = [...beginner1Challenge.regular];
}, 30_000);

beforeEach(() => {
  // Learning-period visibility is evaluated per request, so a test must not straddle a period boundary.
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
  auth.userId = 'student';
  sqlite.exec(
    'DELETE FROM ExerciseSubmission; DELETE FROM ExerciseSession; DELETE FROM ProblemSubmission; DELETE FROM ProblemSession; DELETE FROM User'
  );
  db.insert(users)
    .values([
      { id: 'student', displayName: 'Student' },
      { id: 'other', displayName: 'Other' },
    ])
    .run();
  offerGenerated('fillInBlank2');
  challenge.regular = ['test1'];
  practice.regular = [...defaultPracticeRegular];
  practiceBank = practice.regular;
  practice.fillInBlank = [];
  practice.bugFix = [];
  beginner1Challenge.regular = [...defaultBeginner1Regular];
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(() => {
  db?.$client.close();
  sqlite?.close();
  if (directory) rmSync(directory, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

test('a request from a page opened before the browser graded or generated asks that page to reload', async () => {
  const blank = await start();
  await expect(
    serverCaller.submitExercise({ ...locationOnly(), sessionId: blank.sessionId, code: 'class Main {}' })
  ).rejects.toMatchObject({ code: 'CONFLICT' });
  const regular = await startRegular();
  await expect(
    serverCaller.submitRegularExercise({
      ...locationOnly(),
      sessionId: regular.sessionId,
      requestId: 'pre-deployment',
      context: { problemType: 'executionResult', traceItemIndex: 0 },
      isCorrect: true,
    })
  ).rejects.toMatchObject({ code: 'CONFLICT' });
  expect(exerciseRows().submissions).toEqual([]);
  await submitRegular(regular, 'complete-before-deployment', true);
  const sessions = exerciseRows().sessions;
  for (const request of [
    serverCaller.nextExercise({ ...locationOnly(), sessionId: regular.sessionId, problemFormat: 'regular' }),
    serverCaller.startExercise({ ...locationOnly(), problemFormat: 'regular' }),
    serverCaller.startExercise({ ...locationOnly(), problemFormat: 'bugFix' }),
    serverCaller.nextExercise({ ...locationOnly(), sessionId: blank.sessionId }),
  ])
    await expect(request).rejects.toMatchObject({ code: 'CONFLICT' });
  expect(exerciseRows().sessions).toEqual(sessions);
});

test('stores identity and seed with a durable snapshot, returning a safe DTO', async () => {
  const first = await start();
  const columns = z
    .array(z.object({ name: z.string() }).passthrough())
    .parse(sqlite.prepare("PRAGMA table_info('ExerciseSession')").all());
  const names = new Set(columns.map(({ name }) => name));
  expect(names.has('problemId')).toBe(true);
  expect(names.has('seed')).toBe(true);
  for (const forbidden of [
    'exerciseProblemId',
    'baseProblemId',
    'programTemplate',
    'displayProgram',
    'blankCount',
    'finalBoard',
    'finalTurtles',
    'finalVars',
  ]) {
    expect(names.has(forbidden)).toBe(false);
  }
  const stored = one(
    z
      .object({
        userId: z.string(),
        courseId: z.string(),
        lectureId: z.string(),
        problemId: z.string(),
        seed: z.string(),
      })
      .passthrough(),
    'SELECT * FROM ExerciseSession'
  );
  expect(stored).toMatchObject({
    userId: 'student',
    courseId: 'test',
    lectureId: 'test',
    problemId: 'fillInBlank2',
    seed: expect.any(String),
  });
  expect(Object.keys(first).toSorted()).toEqual(
    ['completed', 'displayProgram', 'finalBoard', 'finalTurtles', 'problemFormat', 'problemId', 'sessionId'].toSorted()
  );
  expect(first.displayProgram).toContain('【1】');
  expect(await start()).toEqual(first);
});

test('an empty challenge list allows only the owner to resume a saved attempt', async () => {
  const exercise = await start();
  offerGenerated();
  challenge.regular = [];
  const { default: page } =
    await import('../../src/app/(withAuth)/courses/[courseId]/lectures/[lectureId]/challenge/page');
  const open = page as unknown as (props: { params: Promise<Location> }) => Promise<ReactNode>;
  await expect(open({ params: Promise.resolve(locationOnly()) })).resolves.toBeDefined();
  expect(await start()).toEqual(exercise);
  auth.userId = 'other';
  await expect(caller.startExercise(locationOnly())).resolves.toEqual({ status: 'noProblems' });
  await expect(open({ params: Promise.resolve({ ...locationOnly(), lectureId: 'missing' }) })).rejects.toThrow(
    'NEXT_NOT_FOUND'
  );
});

test('uses explicit challenge membership and distinguishes empty and invalid configurations', async () => {
  const exercise = await start();
  expect(exercise.problemId).toBe('fillInBlank2');
  sqlite.exec('DELETE FROM ExerciseSession');
  offerGenerated();
  await expect(caller.startExercise(locationOnly())).resolves.toEqual({ status: 'noProblems' });
  await expect(caller.startExercise({ courseId: 'missing', lectureId: 'test' })).rejects.toMatchObject({
    code: 'NOT_FOUND',
  });
  await expect(caller.startExercise({ courseId: 'test', lectureId: 'missing' })).rejects.toMatchObject({
    code: 'NOT_FOUND',
  });
  offerGenerated('test1');
  await expect(caller.startExercise(locationOnly())).resolves.toMatchObject({ problemId: 'test1' });
  sqlite.exec('DELETE FROM ExerciseSession');
  expect(one(z.object({ count: z.number() }), 'SELECT COUNT(*) AS count FROM ExerciseSession').count).toBe(0);
  offerGenerated('fillInBlank2');
  expect(await start()).toMatchObject({ problemId: 'fillInBlank2', completed: false });
});

test('keeps incorrect and time-limit attempts retryable on the same problem', async () => {
  const exercise = await start();
  const wrong = await submission(exercise.sessionId, ['x']);
  expect(await caller.submitExercise(wrong)).toMatchObject({ status: 'incorrect' });
  const endless = {
    ...locationOnly(),
    sessionId: exercise.sessionId,
    code: 'public class Main { public static void main(String[] args) { while (true) {} } }',
  };
  expect(await caller.submitExercise(endless)).toEqual({ status: 'incorrect', detail: 'Time limit exceeded.' });
  expect(sqlite.prepare('SELECT status, code, answers FROM ExerciseSubmission ORDER BY id').all()).toEqual([
    { status: 'incorrect', code: wrong.code, answers: null },
    { status: 'incorrect', code: endless.code, answers: null },
  ]);
  expect(await start()).toMatchObject({ sessionId: exercise.sessionId, completed: false });
});

test('rejects cross-user and location-mismatched access without mutation', async () => {
  const exercise = await start();
  const before = exerciseRows();
  auth.userId = 'other';
  await expect(caller.submitExercise(await submission(exercise.sessionId, ['x + 1']))).rejects.toMatchObject({
    code: 'UNAUTHORIZED',
  });
  auth.userId = 'student';
  await expect(
    caller.nextExercise({ courseId: 'test', lectureId: 'other', sessionId: exercise.sessionId })
  ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  expect(exerciseRows()).toEqual(before);
});

test('resumes only the current user and location session', async () => {
  auth.userId = 'other';
  const otherUser = await start();
  auth.userId = 'student';
  const otherLectureValue = await caller.startExercise({ courseId: 'test', lectureId: 'other' });
  const otherLecture = asExercise(otherLectureValue);

  const own = await start();
  expect(own.sessionId).not.toBe(otherUser.sessionId);
  expect(own.sessionId).not.toBe(otherLecture.sessionId);
  expect(await start()).toEqual(own);
  expect(one(z.object({ count: z.number() }), 'SELECT COUNT(*) AS count FROM ExerciseSession').count).toBe(3);
});

test('rolls back both sides of correct submission atomicity', async () => {
  const exercise = await start();
  sqlite.exec(
    "CREATE TRIGGER reject_exercise_submission BEFORE INSERT ON ExerciseSubmission BEGIN SELECT RAISE(ABORT, 'rejected'); END"
  );
  try {
    await expect(caller.submitExercise(await submission(exercise.sessionId, ['x + 1']))).rejects.toThrow();
    expect(exerciseRows()).toMatchObject({ submissions: [], sessions: [expect.any(Object)] });
    expect(completion(exercise.sessionId)).toBeNull();
  } finally {
    sqlite.exec('DROP TRIGGER reject_exercise_submission');
  }
  sqlite.exec(
    "CREATE TRIGGER reject_exercise_completion BEFORE UPDATE OF completedAt ON ExerciseSession BEGIN SELECT RAISE(ABORT, 'rejected'); END"
  );
  try {
    await expect(caller.submitExercise(await submission(exercise.sessionId, ['x + 1']))).rejects.toThrow();
    expect(exerciseRows()).toMatchObject({ submissions: [], sessions: [expect.any(Object)] });
    expect(completion(exercise.sessionId)).toBeNull();
  } finally {
    sqlite.exec('DROP TRIGGER reject_exercise_completion');
  }
});

test('deduplicates concurrent start, correct replay, and Next while isolating ordinary records', async () => {
  const normal = db
    .insert(problemSessions)
    .values({
      userId: 'student',
      courseId: 'test',
      lectureId: 'test',
      problemId: 'test1',
      problemVariablesSeed: 'normal',
      problemType: 'executionResult',
      traceItemIndex: 0,
      elapsedMilliseconds: 321,
    })
    .returning()
    .get()!;
  db.insert(problemSubmissions)
    .values({
      sessionId: normal.id,
      problemType: normal.problemType,
      traceItemIndex: 0,
      elapsedMilliseconds: 321,
      isCorrect: false,
    })
    .run();
  const normalBefore = normalRows();
  const [exercise, duplicate] = await Promise.all([start(), start()]);
  expect(duplicate).toEqual(exercise);
  const answer = await submission(exercise.sessionId, ['x + 1']);
  const results = await Promise.all([caller.submitExercise(answer), caller.submitExercise(answer)]);
  expect(results.map(({ status }) => status)).toEqual(['correct', 'correct']);
  expect(await caller.submitExercise(answer)).toMatchObject({ status: 'correct' });
  expect(await caller.submitExercise(await submission(exercise.sessionId, ['x']))).toMatchObject({
    status: 'incorrect',
  });
  expect(one(z.object({ count: z.number() }), 'SELECT COUNT(*) AS count FROM ExerciseSubmission').count).toBe(1);
  const nextInput = { ...locationOnly(), sessionId: exercise.sessionId };
  const [next, duplicateNext] = await Promise.all([caller.nextExercise(nextInput), caller.nextExercise(nextInput)]);
  expect(duplicateNext).toEqual(next);
  expect(one(z.object({ count: z.number() }), 'SELECT COUNT(*) AS count FROM ExerciseSession').count).toBe(2);
  expect(normalRows()).toEqual(normalBefore);
});

test('stores distinct concurrent incorrect submissions', async () => {
  const exercise = await start();
  const first = await submission(exercise.sessionId, ['x']);
  const second = await submission(exercise.sessionId, ['x + 2']);
  const results = await Promise.all([caller.submitExercise(first), caller.submitExercise(second)]);
  expect(results.map(({ status }) => status)).toEqual(['incorrect', 'incorrect']);
  expect(sqlite.prepare('SELECT code, status FROM ExerciseSubmission ORDER BY id').all()).toEqual([
    { code: await source(exercise.sessionId, ['x']), status: 'incorrect' },
    { code: await source(exercise.sessionId, ['x + 2']), status: 'incorrect' },
  ]);
  expect(await start()).toMatchObject({ sessionId: exercise.sessionId, completed: false });
});

test('keeps a completed session visible when Next has no candidates and creates one successor on retry', async () => {
  const exercise = await start();
  expect(
    await caller.submitExercise(await submission(exercise.sessionId, await modelAnswers(exercise.sessionId)))
  ).toMatchObject({
    status: 'correct',
  });
  const completed = await start();
  expect(completed).toMatchObject({ sessionId: exercise.sessionId, completed: true });
  expect(one(z.object({ count: z.number() }), 'SELECT COUNT(*) AS count FROM ExerciseSession').count).toBe(1);

  offerGenerated();
  await expect(caller.nextExercise({ ...locationOnly(), sessionId: exercise.sessionId })).resolves.toEqual({
    status: 'noProblems',
  });
  expect(await start()).toEqual(completed);
  expect(one(z.object({ count: z.number() }), 'SELECT COUNT(*) AS count FROM ExerciseSession').count).toBe(1);

  offerGenerated('fillInBlank2');
  const successor = await caller.nextExercise({
    ...locationOnly(),
    sessionId: exercise.sessionId,
  });
  expect(successor).toMatchObject({ completed: false });
  expect(one(z.object({ count: z.number() }), 'SELECT COUNT(*) AS count FROM ExerciseSession').count).toBe(2);
});

test('avoids the immediately previous candidate but keeps completed candidates eligible', async () => {
  offerGenerated('fillInBlank1', 'fillInBlank2');
  const first = await start();
  expect(
    await caller.submitExercise(await submission(first.sessionId, await modelAnswers(first.sessionId)))
  ).toMatchObject({
    status: 'correct',
  });
  const second = asExercise(await caller.nextExercise({ ...locationOnly(), sessionId: first.sessionId }));
  expect(second.problemId).not.toBe(first.problemId);
  expect(
    await caller.submitExercise(await submission(second.sessionId, await modelAnswers(second.sessionId)))
  ).toMatchObject({
    status: 'correct',
  });
  const third = asExercise(await caller.nextExercise({ ...locationOnly(), sessionId: second.sessionId }));
  expect(third.problemId).toBe(first.problemId);

  const beforeReplay = exerciseRows();
  const replayedFirstNext = asExercise(await caller.nextExercise({ ...locationOnly(), sessionId: first.sessionId }));
  expect(replayedFirstNext).toMatchObject({
    sessionId: second.sessionId,
    problemId: second.problemId,
    completed: true,
  });
  expect(exerciseRows()).toEqual(beforeReplay);
});

test('advances a regular session to a regular successor while a newer blank session exists', async () => {
  const regular = await startRegular();
  const blank = await start();
  await submitRegular(regular, 'cross-format-next', true);
  const next = await regularCaller().nextExercise({
    ...locationOnly(),
    sessionId: regular.sessionId,
    problemFormat: 'regular',
  });
  expect(next).toMatchObject({ problemFormat: 'regular', completed: false });
  expect(next.sessionId).toBeGreaterThan(blank.sessionId);
});

test('creates and resumes regular and blank sessions independently', async () => {
  const blank = await start();
  const regular = await startRegular();
  expect(await start()).toEqual(blank);
  expect(await startRegular()).toEqual(regular);
  expect(regular).toMatchObject({
    problemFormat: 'regular',
    problemId: 'test1',
    seed: expect.any(String),
    problemType: 'executionResult',
    traceItemIndex: 0,
    completed: false,
  });
  expect(
    one(
      z.object({ count: z.number() }),
      "SELECT COUNT(*) AS count FROM ExerciseSession WHERE problemFormat = 'regular'"
    ).count
  ).toBe(1);
  expect(one(z.object({ count: z.number() }), 'SELECT COUNT(*) AS count FROM ExerciseSession').count).toBe(2);
});

test('uses only the regular challenge selection without blank fallback', async () => {
  challenge.regular = [];
  await expect(regularCaller().startExercise({ ...locationOnly(), problemFormat: 'regular' })).resolves.toEqual({
    status: 'noProblems',
  });
  challenge.regular = ['notRegistered'];
  await expect(regularCaller().startExercise({ ...locationOnly(), problemFormat: 'regular' })).rejects.toMatchObject({
    code: 'INTERNAL_SERVER_ERROR',
  });
  expect(sqlite.prepare('SELECT * FROM ExerciseSession').all()).toEqual([]);
});

test('keeps regular incorrect verdicts in execution-result mode and derives completion from stored state', async () => {
  const regular = await startRegular();
  for (let index = 0; index < 4; index += 1) {
    const result = await submitRegular(regular, `wrong-${index}`, false);
    expect(result).toMatchObject({
      problemType: 'executionResult',
      traceItemIndex: 0,
      completed: false,
    });
  }
  expect(await submitRegular(regular, 'correct', true)).toMatchObject({ completed: true });
  const submissions = z
    .array(
      z.object({
        problemType: z.literal('executionResult'),
        traceItemIndex: z.literal(0),
        status: z.enum(['correct', 'incorrect']),
        answers: z.null(),
        gradingStage: z.null(),
      })
    )
    .parse(
      sqlite
        .prepare(
          'SELECT problemType, traceItemIndex, status, answers, gradingStage FROM ExerciseSubmission ORDER BY id'
        )
        .all()
    );
  expect(submissions.map(({ status }) => status)).toEqual([...Array.from({ length: 4 }, () => 'incorrect'), 'correct']);
});

test('rejects submitting a corrupted challenge identity and skips it on start without modifying it', async () => {
  const regular = await startRegular();
  sqlite.prepare("UPDATE ExerciseSession SET problemId = 'does-not-exist' WHERE id = ?").run(regular.sessionId);
  const before = exerciseRows();
  await expect(submitRegular(regular, 'corrupt-challenge', true)).rejects.toMatchObject({
    code: 'INTERNAL_SERVER_ERROR',
  });
  expect(exerciseRows()).toEqual(before);
  expectStartSkipsCorruptedRow(await startRegular(), regular.sessionId, before);
});

test('switches regular exercise one way, resumes step 1, then advances and completes at the final trace item', async () => {
  const regular = await startRegular();
  const switched = await regularCaller().switchRegularExerciseToStep({
    ...locationOnly(),
    sessionId: regular.sessionId,
  });
  expect(switched).toMatchObject({
    sessionId: regular.sessionId,
    problemType: 'step',
    traceItemIndex: 1,
  });
  expect(
    await regularCaller().switchRegularExerciseToStep({
      ...locationOnly(),
      sessionId: regular.sessionId,
    })
  ).toEqual(switched);
  expect(await startRegular()).toEqual({ ...switched, programTemplate: expect.any(String) });

  let current = switched;
  while (!current.completed) {
    current = await submitRegular(current, `step-${current.traceItemIndex}`, true);
  }
  const instantiated = await instantiateProblem(regular.problemId, regular.seed as string);
  expect(current.traceItemIndex).toBe(instantiated.traceItems.length - 1);
  await expect(
    regularCaller().switchRegularExerciseToStep({
      ...locationOnly(),
      sessionId: regular.sessionId,
    })
  ).rejects.toMatchObject({ code: 'CONFLICT' });
});

test('deduplicates an exact regular replay and rejects changed or stale request payloads without mutation', async () => {
  const regular = await startRegular();
  const switched = await regularCaller().switchRegularExerciseToStep({
    ...locationOnly(),
    sessionId: regular.sessionId,
  });
  const input = regularSubmission(switched, 'same-request', true);
  const [first, replay] = await Promise.all([
    regularCaller().submitRegularExercise(input),
    regularCaller().submitRegularExercise(input),
  ]);
  expect(replay).toEqual(first);
  expect(one(z.object({ count: z.number() }), 'SELECT COUNT(*) AS count FROM ExerciseSubmission').count).toBe(1);
  const before = exerciseRows();
  await expect(regularCaller().submitRegularExercise({ ...input, isCorrect: false })).rejects.toMatchObject({
    code: 'CONFLICT',
  });
  await expect(
    regularCaller().submitRegularExercise({
      ...input,
      context: { problemType: 'step', traceItemIndex: input.context.traceItemIndex + 1 },
    })
  ).rejects.toMatchObject({ code: 'CONFLICT' });
  await expect(
    regularCaller().submitRegularExercise(regularSubmission(switched, 'stale-request', true))
  ).rejects.toMatchObject({ code: 'CONFLICT' });
  expect(exerciseRows()).toEqual(before);
});

test('serializes different regular request IDs so a newly stale request is not inserted', async () => {
  const regular = await startRegular();
  const switched = await regularCaller().switchRegularExerciseToStep({
    ...locationOnly(),
    sessionId: regular.sessionId,
  });
  const results = await Promise.allSettled([
    submitRegular(switched, 'concurrent-a', true),
    submitRegular(switched, 'concurrent-b', true),
  ]);
  expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
  expect(results.filter(({ status }) => status === 'rejected')).toHaveLength(1);
  expect(one(z.object({ count: z.number() }), 'SELECT COUNT(*) AS count FROM ExerciseSubmission').count).toBe(1);
  expect(sqlite.prepare('SELECT traceItemIndex FROM ExerciseSession WHERE id = ?').get(regular.sessionId)).toEqual({
    traceItemIndex: 2,
  });
});

test.each([{ isCompleted: true }, { problemType: 'step' }, { traceItemIndex: 1 }, { nextTraceItemIndex: 1 }])(
  'rejects a client-selected regular transition field: %s',
  async (extra) => {
    const regular = await startRegular();
    await expect(
      regularCaller().submitRegularExercise({
        ...regularSubmission(regular, 'strict', true),
        ...extra,
      })
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(sqlite.prepare('SELECT * FROM ExerciseSubmission').all()).toEqual([]);
    expect(completion(regular.sessionId)).toBeNull();
  }
);

test.each([{ problemType: 'step' }, { traceItemIndex: 1 }, { isCompleted: true }])(
  'rejects an unknown explicit-regular start field: %s',
  async (extra) => {
    await expect(
      regularCaller().startExercise({ ...locationOnly(), problemFormat: 'regular', ...extra })
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(sqlite.prepare('SELECT * FROM ExerciseSession').all()).toEqual([]);
  }
);

test('keeps omitted-format blank start/Next compatible while explicit regular Next is strict', async () => {
  const blank = await start();
  expect(blank.problemId).toBe('fillInBlank2');
  await caller.submitExercise(await submission(blank.sessionId, await modelAnswers(blank.sessionId)));
  await expect(caller.nextExercise({ ...locationOnly(), sessionId: blank.sessionId })).resolves.toMatchObject({
    completed: false,
  });

  sqlite.exec('DELETE FROM ExerciseSubmission; DELETE FROM ExerciseSession');
  const regular = await startRegular();
  const completed = await submitRegular(regular, 'complete-before-strict-next', true);
  await expect(
    regularCaller().nextExercise({
      ...locationOnly(),
      sessionId: completed.sessionId,
      problemFormat: 'regular',
      nextTraceItemIndex: 1,
    })
  ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  expect(one(z.object({ count: z.number() }), 'SELECT COUNT(*) AS count FROM ExerciseSession').count).toBe(1);
});

test('rolls back regular submission and transition together', async () => {
  const regular = await startRegular();
  sqlite.exec(
    "CREATE TRIGGER reject_regular_completion BEFORE UPDATE OF completedAt ON ExerciseSession BEGIN SELECT RAISE(ABORT, 'rejected'); END"
  );
  try {
    await expect(submitRegular(regular, 'rollback', true)).rejects.toThrow();
    expect(sqlite.prepare('SELECT * FROM ExerciseSubmission').all()).toEqual([]);
    expect(completion(regular.sessionId)).toBeNull();
  } finally {
    sqlite.exec('DROP TRIGGER reject_regular_completion');
  }
});

test('authorizes regular format and location and keeps Next in regular execution-result mode', async () => {
  const regular = await startRegular();
  await expect(
    regularCaller().nextExercise({
      ...locationOnly(),
      sessionId: regular.sessionId,
      problemFormat: 'regular',
    })
  ).rejects.toMatchObject({ code: 'CONFLICT' });
  const before = exerciseRows();
  auth.userId = 'other';
  await expect(submitRegular(regular, 'other-user', true)).rejects.toMatchObject({
    code: 'UNAUTHORIZED',
  });
  auth.userId = 'student';
  await expect(
    regularCaller().submitRegularExercise({
      ...regularSubmission(regular, 'other-location', true),
      lectureId: 'other',
    })
  ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  expect(exerciseRows()).toEqual(before);

  const completed = await submitRegular(regular, 'complete', true);
  challenge.regular = ['test1', 'test2'];
  const next = await regularCaller().nextExercise({
    ...locationOnly(),
    sessionId: completed.sessionId,
    problemFormat: 'regular',
  });
  expect(next).toMatchObject({
    problemFormat: 'regular',
    problemType: 'executionResult',
    traceItemIndex: 0,
  });
  expect(next.problemId).not.toBe(regular.problemId);
});

test('rejects cross-format and expired regular access without mutation', async () => {
  const blank = await start();
  await expect(
    regularCaller().submitRegularExercise({
      ...locationOnly(),
      sessionId: blank.sessionId,
      requestId: 'wrong-format',
      context: { problemType: 'executionResult', traceItemIndex: 0 },
      isCorrect: true,
    })
  ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });

  const regular = await startRegular();
  sqlite.prepare('UPDATE ExerciseSession SET createdAt = 0 WHERE id = ?').run(regular.sessionId);
  vi.setSystemTime(new Date('2026-07-15T12:00:00+09:00'));
  const before = exerciseRows();
  await expect(submitRegular(regular, 'expired', true)).rejects.toMatchObject({
    code: 'NOT_FOUND',
  });
  expect(exerciseRows()).toEqual(before);
});

test('completes a step session whose stored index is past the final trace item of the current definition', async () => {
  const regular = await startRegular();
  const instantiated = await instantiateProblem(regular.problemId, regular.seed as string);
  // A definition edited to have fewer steps leaves an active session beyond the regenerated trace.
  sqlite
    .prepare("UPDATE ExerciseSession SET problemType = 'step', traceItemIndex = ? WHERE id = ?")
    .run(instantiated.traceItems.length + 1, regular.sessionId);
  const resumed = await startRegular();
  expect(await submitRegular(resumed, 'past-final', true)).toMatchObject({ completed: true });
});

test('refuses to resume or advertise a regular session whose problem is unavailable or moved to practice', async () => {
  const { getAvailableExerciseFormats } =
    await import('../../src/infrastructures/trpcBackend/routers/exerciseEligibility');
  for (const unavailableId of ['removedProblem', defaultPracticeRegular[0]!]) {
    sqlite.exec('DELETE FROM ExerciseSubmission; DELETE FROM ExerciseSession');
    challenge.regular = ['test1'];
    const regular = await startRegular();
    sqlite.prepare('UPDATE ExerciseSession SET problemId = ? WHERE id = ?').run(unavailableId, regular.sessionId);
    challenge.regular = [];
    expect(getAvailableExerciseFormats({ userId: 'student', ...locationOnly(), mode: 'challenge' })).toEqual([
      'fillInBlank',
      'bugFix',
    ]);
    await expect(regularCaller().startExercise({ ...locationOnly(), problemFormat: 'regular' })).resolves.toEqual({
      status: 'noProblems',
    });
    challenge.regular = ['test1'];
    const before = exerciseRows();
    const fresh = await startRegular();
    expect(fresh.problemId).toBe('test1');
    expectStartSkipsCorruptedRow(fresh, regular.sessionId, before);
  }
});

test('rejects switching blank, later-step, and corrupt regular states', async () => {
  const blank = await start();
  await expect(
    regularCaller().switchRegularExerciseToStep({ ...locationOnly(), sessionId: blank.sessionId })
  ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });

  const regular = await startRegular();
  sqlite
    .prepare("UPDATE ExerciseSession SET problemType = 'step', traceItemIndex = 2 WHERE id = ?")
    .run(regular.sessionId);
  await expect(
    regularCaller().switchRegularExerciseToStep({
      ...locationOnly(),
      sessionId: regular.sessionId,
    })
  ).rejects.toMatchObject({ code: 'CONFLICT' });
  sqlite
    .prepare("UPDATE ExerciseSession SET problemType = 'executionResult', traceItemIndex = 1 WHERE id = ?")
    .run(regular.sessionId);
  await expect(
    regularCaller().switchRegularExerciseToStep({
      ...locationOnly(),
      sessionId: regular.sessionId,
    })
  ).rejects.toMatchObject({ code: 'CONFLICT' });
});

test('leaves normal session and submission rows unchanged during regular challenge transitions', async () => {
  const normal = db
    .insert(problemSessions)
    .values({
      userId: 'student',
      courseId: 'test',
      lectureId: 'test',
      problemId: 'test1',
      problemVariablesSeed: 'normal-regular-invariant',
      problemType: 'executionResult',
      traceItemIndex: 0,
      elapsedMilliseconds: 10,
    })
    .returning()
    .get()!;
  db.insert(problemSubmissions)
    .values({
      sessionId: normal.id,
      problemType: 'executionResult',
      traceItemIndex: 0,
      elapsedMilliseconds: 10,
      isCorrect: false,
    })
    .run();
  const before = normalRows();
  const regular = await startRegular();
  await submitRegular(regular, 'normal-invariant-wrong', false);
  await regularCaller().switchRegularExerciseToStep({
    ...locationOnly(),
    sessionId: regular.sessionId,
  });
  expect(normalRows()).toEqual(before);
});

test('leaves a regular session unchanged when the step switch update fails', async () => {
  const regular = await startRegular();
  sqlite.exec(
    "CREATE TRIGGER reject_regular_switch BEFORE UPDATE OF problemType ON ExerciseSession BEGIN SELECT RAISE(ABORT, 'rejected'); END"
  );
  try {
    await expect(
      regularCaller().switchRegularExerciseToStep({
        ...locationOnly(),
        sessionId: regular.sessionId,
      })
    ).rejects.toThrow();
    expect(
      sqlite.prepare('SELECT problemType, traceItemIndex FROM ExerciseSession WHERE id = ?').get(regular.sessionId)
    ).toEqual({
      problemType: 'executionResult',
      traceItemIndex: 0,
    });
  } finally {
    sqlite.exec('DROP TRIGGER reject_regular_switch');
  }
});

test('practice resumes independently, repeats through step mode, and leaves overlapping graded records unchanged', async () => {
  const practice = await startPractice();
  const normal = db
    .insert(problemSessions)
    .values({
      id: practice.sessionId,
      userId: 'student',
      courseId: 'test',
      lectureId: 'test',
      problemId: 'test1',
      problemVariablesSeed: 'graded-overlap',
      problemType: 'executionResult',
      traceItemIndex: 0,
      elapsedMilliseconds: 321,
    })
    .returning()
    .get()!;
  db.insert(problemSubmissions)
    .values({
      sessionId: normal.id,
      problemType: 'executionResult',
      traceItemIndex: 0,
      elapsedMilliseconds: 321,
      isCorrect: false,
    })
    .run();
  const gradedBefore = normalRows();
  const challenge = await startRegular();
  expect(challenge.sessionId).not.toBe(practice.sessionId);
  expect(practiceBank).toContain(practice.problemId);
  expect(await startPractice()).toEqual(practice);
  expect(await startRegular()).toEqual(challenge);

  const wrongInput = practiceSubmission(practice, 'shared-request', false);
  const [wrong, replay] = await Promise.all([
    runtimeCaller.mutation('submitRegularExercise', wrongInput),
    runtimeCaller.mutation('submitRegularExercise', wrongInput),
  ]);
  expect(replay).toEqual(wrong);
  expect(wrong).toMatchObject({ completed: false, problemType: 'executionResult', traceItemIndex: 0 });
  await submitRegular(challenge, 'shared-request', false);
  const challengeBefore = sqlite.prepare('SELECT * FROM ExerciseSession WHERE id = ?').get(challenge.sessionId);
  const challengeAttemptsBefore = sqlite
    .prepare('SELECT * FROM ExerciseSubmission WHERE sessionId = ?')
    .all(challenge.sessionId);
  const switched = regularDisplaySchema.parse(
    await runtimeCaller.mutation('switchRegularExerciseToStep', practiceSession(practice.sessionId))
  );
  expect(switched).toMatchObject({
    sessionId: practice.sessionId,
    seed: practice.seed,
    problemType: 'step',
    traceItemIndex: 1,
  });
  expect(await startPractice()).toEqual(switched);
  let current = switched;
  while (!current.completed) {
    expect(current.traceItemIndex).toBeLessThan(500);
    const previousIndex = current.traceItemIndex;
    current = regularDisplaySchema.parse(
      await runtimeCaller.mutation('submitRegularExercise', practiceSubmission(current, `step-${previousIndex}`, true))
    );
    if (!current.completed) expect(current.traceItemIndex).toBe(previousIndex + 1);
  }
  expect(await startPractice()).toEqual(current);
  const nextInput = { ...practiceSession(practice.sessionId), problemFormat: 'regular' as const };
  const [nextValue, duplicate] = await Promise.all([
    runtimeCaller.mutation('nextExercise', nextInput),
    runtimeCaller.mutation('nextExercise', nextInput),
  ]);
  expect(duplicate).toEqual(nextValue);
  const next = regularDisplaySchema.parse(nextValue);
  expect(next).toMatchObject({ completed: false, problemType: 'executionResult', traceItemIndex: 0 });
  expect(next.sessionId).not.toBe(practice.sessionId);
  expect(next.seed).not.toBe(practice.seed);
  expect(next.problemId).not.toBe(practice.problemId);
  expect(await startPractice()).toEqual(next);
  expect(sqlite.prepare('SELECT * FROM ExerciseSession WHERE id = ?').get(challenge.sessionId)).toEqual(
    challengeBefore
  );
  expect(sqlite.prepare('SELECT * FROM ExerciseSubmission WHERE sessionId = ?').all(challenge.sessionId)).toEqual(
    challengeAttemptsBefore
  );
  expect(
    sqlite.prepare('SELECT status FROM ExerciseSubmission WHERE sessionId = ? ORDER BY id').all(practice.sessionId)
  ).toEqual([
    { status: 'incorrect' },
    ...Array.from({ length: current.traceItemIndex }, () => ({ status: 'correct' })),
  ]);
  expect(normalRows()).toEqual(gradedBefore);
});

test('reopening an assignment resumes its saved step and seed until completion', async () => {
  const { default: problemPage } =
    await import('../../src/app/(withAuth)/courses/[courseId]/lectures/[lectureId]/problems/[problemId]/page');
  const route = problemPage as unknown as (props: {
    params: Promise<Location & { problemId: string }>;
  }) => Promise<ReactNode>;
  const page = z.object({
    props: z.object({
      initialProblemSession: z.object({
        id: z.number(),
        problemVariablesSeed: z.string().min(1),
        problemType: z.string(),
        traceItemIndex: z.number(),
      }),
    }),
  });
  const open = async (courseId: string): Promise<z.infer<typeof page>['props']['initialProblemSession']> => {
    const result = await route({ params: Promise.resolve({ courseId, lectureId: 'lecture1', problemId: 'straight' }) });
    return page.parse(result).props.initialProblemSession;
  };
  const first = await open('tuBeginner1');
  await caller.updateProblemSession({ id: first.id, problemType: 'step', traceItemIndex: 1 });
  const before = normalRows();
  await expect(open('tuBeginner2')).rejects.toThrow('NEXT_NOT_FOUND');
  expect(await open('tuBeginner1')).toEqual({ ...first, problemType: 'step', traceItemIndex: 1 });
  expect(normalRows()).toEqual(before);
  await caller.createProblemSubmission({
    sessionId: first.id,
    problemType: 'step',
    traceItemIndex: 1,
    isCorrect: true,
    isCompleted: true,
    incrementalElapsedMilliseconds: 100,
  });
  vi.setSystemTime(Date.now() + 1);
  const fresh = await open('tuBeginner1');
  expect(fresh).toMatchObject({ problemType: 'executionResult', traceItemIndex: 0 });
  expect(fresh.id).not.toBe(first.id);
  expect(fresh.problemVariablesSeed).not.toBe(first.problemVariablesSeed);
  expect(normalRows().sessions).toHaveLength(2);
});

test('normal URLs reject practice and foreign membership before inserting, and rendered graded progress survives practice completion', async () => {
  const { default: problemPage } =
    await import('../../src/app/(withAuth)/courses/[courseId]/lectures/[lectureId]/problems/[problemId]/page');
  const { default: lecturePage } =
    await import('../../src/app/(withAuth)/courses/[courseId]/lectures/[lectureId]/page');
  const route = problemPage as unknown as (props: {
    params: Promise<Location & { problemId: string }>;
  }) => Promise<ReactNode>;
  const lecture = lecturePage as unknown as (props: { params: Promise<Location> }) => Promise<ReactNode>;
  const renderLecture = async (): Promise<string> =>
    renderToStaticMarkup(createElement(ChakraProvider, {}, await lecture({ params: Promise.resolve(locationOnly()) })));
  const beforeInvalid = normalRows();
  for (const problemId of ['practiceEasyV1TestL1ScalarUpdateV1', 'practiceTestL1A', 'test2', 'missing', 'toString']) {
    await expect(route({ params: Promise.resolve({ ...locationOnly(), problemId }) })).rejects.toThrow(
      'NEXT_NOT_FOUND'
    );
    expect(normalRows()).toEqual(beforeInvalid);
  }
  await route({ params: Promise.resolve({ ...locationOnly(), problemId: 'test1' }) });
  const graded = await db.query.problemSessions.findFirst({ where: { problemId: 'test1' } });
  expect(graded).toBeDefined();
  if (!graded) throw new Error('Valid normal URL must create a graded session');
  db.insert(problemSubmissions)
    .values({
      sessionId: graded.id,
      problemType: 'executionResult',
      traceItemIndex: 0,
      elapsedMilliseconds: 71,
      isCorrect: false,
    })
    .run();
  const gradedBefore = normalRows();
  const progressBefore = await renderLecture();
  expect(progressBefore).toContain('aria-valuenow="0"');
  expect(progressBefore).toContain('初回の不正解');
  expect(progressBefore).toContain('未完了');
  const practice = await startPractice();
  await runtimeCaller.mutation(
    'submitRegularExercise',
    practiceSubmission(practice, 'practice-wrong-for-progress', false)
  );
  const completed = regularDisplaySchema.parse(
    await runtimeCaller.mutation(
      'submitRegularExercise',
      practiceSubmission(practice, 'practice-complete-for-progress', true)
    )
  );
  expect(completed.completed).toBe(true);
  await runtimeCaller.mutation('nextExercise', { ...practiceSession(practice.sessionId), problemFormat: 'regular' });
  expect(normalRows()).toEqual(gradedBefore);
  expect(await renderLecture()).toBe(progressBefore);
});

test('practice and challenge reject each other’s session IDs on submit, switch, and Next', async () => {
  const challenge = await startRegular();
  const practice = await startPractice();
  const before = exerciseRows();
  for (const [session, learningMode] of [
    [challenge, 'practice'],
    [practice, 'challenge'],
  ] as const) {
    const location = { ...locationOnly(), sessionId: session.sessionId, learningMode };
    const submit = { ...practiceSubmission(session, 'wrong-mode', true), learningMode };
    await expect(runtimeCaller.mutation('submitRegularExercise', submit)).rejects.toMatchObject({
      data: { code: 'UNAUTHORIZED' },
    });
    await expect(runtimeCaller.mutation('switchRegularExerciseToStep', location)).rejects.toMatchObject({
      data: { code: 'UNAUTHORIZED' },
    });
    await expect(
      runtimeCaller.mutation('nextExercise', { ...location, problemFormat: 'regular' })
    ).rejects.toMatchObject({
      data: { code: 'UNAUTHORIZED' },
    });
  }
  expect(exerciseRows()).toEqual(before);
});

test('practice rejects omitted format and client-authored selectors without creating sessions', async () => {
  const before = exerciseRows();
  await expect(
    runtimeCaller.mutation('startExercise', { ...locationOnly(), learningMode: 'practice' as const })
  ).rejects.toMatchObject({
    data: { code: 'BAD_REQUEST' },
  });
  for (const problemFormat of ['regular', 'fillInBlank', 'bugFix'] as const) {
    for (const extra of [{ problemId: 'test1' }, { seed: 'client-seed' }, { source: 'class Main {}' }]) {
      const input = { ...locationOnly(), learningMode: 'practice' as const, problemFormat, ...extra };
      await expect(runtimeCaller.mutation('startExercise', input)).rejects.toMatchObject({
        data: { code: 'BAD_REQUEST' },
      });
    }
  }
  expect(exerciseRows()).toEqual(before);
});

test('practice rejects unknown and inherited course or lecture names without creating sessions', async () => {
  const before = exerciseRows();
  for (const location of [
    { courseId: 'missing', lectureId: 'test' },
    { courseId: '__proto__', lectureId: 'test' },
    { courseId: 'constructor', lectureId: 'test' },
    { courseId: 'test', lectureId: 'missing' },
    { courseId: 'test', lectureId: '__proto__' },
  ]) {
    const input = { ...location, learningMode: 'practice' as const, problemFormat: 'regular' as const };
    await expect(runtimeCaller.mutation('startExercise', input)).rejects.toMatchObject({ data: { code: 'NOT_FOUND' } });
  }
  expect(exerciseRows()).toEqual(before);
});

test('practice rejects blank submission and Next when given a challenge session', async () => {
  const blank = await start();
  await runtimeCaller.mutation(
    'submitExercise',
    await submission(blank.sessionId, await modelAnswers(blank.sessionId))
  );
  const before = exerciseRows();
  const submit = {
    ...(await submission(blank.sessionId, await modelAnswers(blank.sessionId))),
    learningMode: 'practice' as const,
    problemFormat: 'fillInBlank' as const,
  };
  await expect(runtimeCaller.mutation('submitExercise', submit)).rejects.toMatchObject({
    data: { code: 'UNAUTHORIZED' },
  });
  const next = { ...practiceSession(blank.sessionId), problemFormat: 'fillInBlank' as const };
  await expect(runtimeCaller.mutation('nextExercise', next)).rejects.toMatchObject({ data: { code: 'UNAUTHORIZED' } });
  expect(exerciseRows()).toEqual(before);
});

test('practice Next skips a newer session whose problem left the bank and continues with a current problem', async () => {
  const first = await startPractice();
  await runtimeCaller.mutation('submitRegularExercise', practiceSubmission(first, 'complete-first', true));
  const second = regularDisplaySchema.parse(
    await runtimeCaller.mutation('nextExercise', { ...practiceSession(first.sessionId), problemFormat: 'regular' })
  );
  sqlite.prepare("UPDATE ExerciseSession SET problemId = 'practiceTestL1Removed' WHERE id = ?").run(second.sessionId);
  const corrupted = exerciseRows();
  const next = regularDisplaySchema.parse(
    await runtimeCaller.mutation('nextExercise', { ...practiceSession(first.sessionId), problemFormat: 'regular' })
  );
  expect(next.sessionId).not.toBe(second.sessionId);
  expect(practiceBank).toContain(next.problemId);
  const after = exerciseRows();
  expect(after.sessions.slice(0, corrupted.sessions.length)).toEqual(corrupted.sessions);
  expect(after.sessions).toHaveLength(corrupted.sessions.length + 1);
});

test('practice fails closed when its stored identity is replaced by a graded template', async () => {
  const practice = await startPractice();
  sqlite.prepare("UPDATE ExerciseSession SET problemId = 'test1' WHERE id = ?").run(practice.sessionId);
  const corrupted = exerciseRows();
  expectStartSkipsCorruptedRow(await startPractice(), practice.sessionId, corrupted);
  const before = exerciseRows();
  await expect(
    runtimeCaller.mutation('submitRegularExercise', practiceSubmission(practice, 'corrupt', true))
  ).rejects.toMatchObject({
    data: { code: 'CONFLICT' },
  });
  await expect(
    runtimeCaller.mutation('switchRegularExerciseToStep', practiceSession(practice.sessionId))
  ).rejects.toMatchObject({
    data: { code: 'CONFLICT' },
  });
  expect(exerciseRows()).toEqual(before);
});

test.each(['practiceTestL1Unknown', 'test1', 'practiceEasyV1Beginner1L1TerminalTurnV1'])(
  'practice rejects unknown, graded, or wrong-location identity %s without writes',
  async (problemId) => {
    const initial = await startPractice();
    sqlite.prepare('UPDATE ExerciseSession SET problemId = ? WHERE id = ?').run(problemId, initial.sessionId);
    const corrupted = exerciseRows();
    expectStartSkipsCorruptedRow(await startPractice(), initial.sessionId, corrupted);
    const before = exerciseRows();
    await expect(
      runtimeCaller.mutation('submitRegularExercise', practiceSubmission(initial, 'invalid-identity', false))
    ).rejects.toMatchObject({ data: { code: 'CONFLICT' } });
    expect(exerciseRows()).toEqual(before);
    await expect(
      runtimeCaller.mutation('switchRegularExerciseToStep', practiceSession(initial.sessionId))
    ).rejects.toMatchObject({ data: { code: 'CONFLICT' } });
    expect(exerciseRows()).toEqual(before);
    await expect(
      runtimeCaller.mutation('nextExercise', { ...practiceSession(initial.sessionId), problemFormat: 'regular' })
    ).rejects.toMatchObject({ data: { code: 'CONFLICT' } });
    expect(exerciseRows()).toEqual(before);
  }
);

test.each([
  { problemType: 'executionResult', traceItemIndex: 1 },
  { problemType: 'step', traceItemIndex: 0 },
  { problemType: 'step', traceItemIndex: -1 },
  { problemType: 'unknown', traceItemIndex: 0 },
])('practice rejects invalid regular state $problemType/$traceItemIndex without writes', async (state) => {
  const initial = await startPractice();
  sqlite
    .prepare('UPDATE ExerciseSession SET problemId = ?, problemType = ?, traceItemIndex = ? WHERE id = ?')
    .run(initial.problemId, state.problemType, state.traceItemIndex, initial.sessionId);
  const before = exerciseRows();
  await expect(startPractice()).rejects.toMatchObject({ data: { code: 'CONFLICT' } });
  expect(exerciseRows()).toEqual(before);
});

test('practice rejects another user, lecture, and expired learning period without mutation', async () => {
  const practice = await startPractice();
  const before = exerciseRows();
  auth.userId = 'other';
  await expect(
    runtimeCaller.mutation('submitRegularExercise', practiceSubmission(practice, 'other-user', true))
  ).rejects.toMatchObject({
    data: { code: 'UNAUTHORIZED' },
  });
  auth.userId = 'student';
  await expect(
    runtimeCaller.mutation('switchRegularExerciseToStep', {
      ...practiceSession(practice.sessionId),
      lectureId: 'other',
    })
  ).rejects.toMatchObject({ data: { code: 'UNAUTHORIZED' } });
  expect(exerciseRows()).toEqual(before);
  sqlite.prepare('UPDATE ExerciseSession SET createdAt = 0 WHERE id = ?').run(practice.sessionId);
  vi.setSystemTime(new Date('2026-07-15T12:00:00+09:00'));
  const expiredBefore = exerciseRows();
  await expect(
    runtimeCaller.mutation('submitRegularExercise', practiceSubmission(practice, 'expired', true))
  ).rejects.toMatchObject({
    data: { code: 'NOT_FOUND' },
  });
  expect(exerciseRows()).toEqual(expiredBefore);
});

const regularDisplaySchema = z.object({
  problemFormat: z.literal('regular'),
  sessionId: z.number(),
  problemId: z.string(),
  seed: z.string(),
  problemType: z.enum(['executionResult', 'step']),
  traceItemIndex: z.number(),
  completed: z.boolean(),
});
const startPractice = async (): Promise<z.infer<typeof regularDisplaySchema>> => {
  const input = { ...locationOnly(), learningMode: 'practice' as const, problemFormat: 'regular' as const };
  return regularDisplaySchema.parse(await runtimeCaller.mutation('startExercise', input));
};
const practiceSession = (sessionId: number): Location & { sessionId: number; learningMode: 'practice' } => ({
  ...locationOnly(),
  sessionId,
  learningMode: 'practice' as const,
});
const practiceSubmission = (
  exercise: z.infer<typeof regularDisplaySchema>,
  requestId: string,
  isCorrect: boolean
): RegularSubmissionInput & { learningMode: 'practice' } => ({
  ...practiceSession(exercise.sessionId),
  requestId,
  context: { problemType: exercise.problemType, traceItemIndex: exercise.traceItemIndex },
  isCorrect,
});

const storedProblemSchema = z.object({
  problemId: z.string(),
  seed: z.string(),
  generatedProblem: z.string().nullish(),
});
const findStoredProblem = (sessionId: number): StoredProblem | undefined =>
  storedProblemSchema
    .optional()
    .parse(sqlite.prepare('SELECT problemId, seed, generatedProblem FROM ExerciseSession WHERE id = ?').get(sessionId));
const start = async (): Promise<Exercise> => {
  const value = await caller.startExercise(locationOnly());
  return asExercise(value);
};
type RegularExercise = Exercise & {
  problemFormat: 'regular';
  seed: string;
  problemType: 'executionResult' | 'step';
  traceItemIndex: number;
};
interface RegularSubmissionInput extends Location {
  [key: string]: unknown;
  sessionId: number;
  requestId: string;
  context: { problemType: RegularExercise['problemType']; traceItemIndex: number };
  isCorrect: boolean;
}
const regularCaller = (): Record<string, (input: Record<string, unknown>) => Promise<RegularExercise>> =>
  caller as never;
const startRegular = async (): Promise<RegularExercise> =>
  (await regularCaller().startExercise({
    ...locationOnly(),
    problemFormat: 'regular',
  })) as RegularExercise;
const regularSubmission = (
  exercise: RegularExercise,
  requestId: string,
  isCorrect: boolean
): RegularSubmissionInput => ({
  ...locationOnly(),
  sessionId: exercise.sessionId,
  requestId,
  context: { problemType: exercise.problemType, traceItemIndex: exercise.traceItemIndex },
  isCorrect,
});
const submitRegular = async (
  exercise: RegularExercise,
  requestId: string,
  isCorrect: boolean
): Promise<RegularExercise> => regularCaller().submitRegularExercise(regularSubmission(exercise, requestId, isCorrect));
const asExercise = (value: unknown): Exercise => exerciseSchema.parse(value);
const locationOnly = (): Location => ({ courseId: 'test', lectureId: 'test' });
const submission = async (sessionId: number, answers: string[]): Promise<Submission> => ({
  ...locationOnly(),
  sessionId,
  code: await source(sessionId, answers),
});
const source = async (sessionId: number, answers: string[]): Promise<string> => {
  const stored = z
    .object({ problemId: z.string(), seed: z.string() })
    .parse(sqlite.prepare('SELECT problemId, seed, generatedProblem FROM ExerciseSession WHERE id = ?').get(sessionId));
  const problem = await instantiateProblem(stored.problemId, placeholderSeed(stored.seed));
  return fillBlanks(problem.displayProgramTemplate, answers);
};
const one = <T>(schema: z.ZodType<T>, sql: string): T => schema.parse(sqlite.prepare(sql).get());
const completion = (sessionId: number): number | null =>
  z
    .object({ completedAt: z.number().nullable() })
    .parse(sqlite.prepare('SELECT completedAt FROM ExerciseSession WHERE id = ?').get(sessionId)).completedAt;
const modelAnswers = async (sessionId: number): Promise<string[]> => {
  const stored = z
    .object({ problemId: z.string(), seed: z.string() })
    .parse(sqlite.prepare('SELECT problemId, seed, generatedProblem FROM ExerciseSession WHERE id = ?').get(sessionId));
  const problem = await instantiateProblem(stored.problemId, placeholderSeed(stored.seed));
  return problem.blankAnswers;
};
const expectStartSkipsCorruptedRow = (
  started: { sessionId: number },
  corruptedId: number,
  before: ReturnType<typeof exerciseRows>
): void => {
  expect(started.sessionId).not.toBe(corruptedId);
  const after = exerciseRows();
  expect(after.sessions.slice(0, before.sessions.length)).toEqual(before.sessions);
  expect(after.sessions).toHaveLength(before.sessions.length + 1);
  expect(after.submissions).toEqual(before.submissions);
};
const exerciseRows = (): { sessions: unknown[]; submissions: unknown[] } => ({
  sessions: sqlite.prepare('SELECT * FROM ExerciseSession ORDER BY id').all(),
  submissions: sqlite.prepare('SELECT * FROM ExerciseSubmission ORDER BY id').all(),
});
const normalRows = (): { sessions: unknown[]; submissions: unknown[] } => ({
  sessions: sqlite.prepare('SELECT * FROM ProblemSession ORDER BY id').all(),
  submissions: sqlite.prepare('SELECT * FROM ProblemSubmission ORDER BY id').all(),
});

test('merges only identical in-flight source and grades settled retries again', async () => {
  const exercise = await start();
  const input = await submission(exercise.sessionId, ['x']);
  const different = await submission(exercise.sessionId, ['x + 2']);
  const results = await Promise.all([
    caller.submitExercise(input),
    caller.submitExercise(input),
    caller.submitExercise(different),
  ]);
  expect(results.map(({ status }) => status)).toEqual(['incorrect', 'incorrect', 'incorrect']);
  expect(sqlite.prepare('SELECT code FROM ExerciseSubmission ORDER BY id').all()).toEqual([
    { code: input.code },
    { code: different.code },
  ]);
  expect(await caller.submitExercise(input)).toMatchObject({ status: 'incorrect' });
  expect(sqlite.prepare('SELECT code FROM ExerciseSubmission ORDER BY id').all()).toEqual([
    { code: input.code },
    { code: different.code },
    { code: input.code },
  ]);
});

test('challenge API returns compiler diagnostics and preserves retry history', async () => {
  const code = 'class Main {\n public static void main(String[] args) {\n  missing();\n }\n}';
  const exercise = await start();
  for (let attempt = 0; attempt < 2; attempt += 1) {
    expect(await caller.submitExercise({ ...locationOnly(), sessionId: exercise.sessionId, code })).toEqual({
      status: 'incorrect',
      detail: 'Compile error.',
      diagnostics: [{ line: 3, message: expect.stringMatching(/[ぁ-ん]/) }],
    });
  }
  expect(sqlite.prepare('SELECT code FROM ExerciseSubmission').all()).toEqual([{ code }, { code }]);
  expect(sqlite.prepare('SELECT completedAt FROM ExerciseSession WHERE id = ?').get(exercise.sessionId)).toEqual({
    completedAt: null,
  });
});

type EndFormat = 'regular' | 'fillInBlank';
interface EndExercise {
  sessionId: number;
  problemId: string;
  completed: boolean;
}
const endExerciseDisplay = z
  .object({ sessionId: z.number(), problemId: z.string(), completed: z.boolean() })
  .passthrough();
const endInput = (sessionId: number, problemFormat: EndFormat): Record<string, unknown> => ({
  ...locationOnly(),
  sessionId,
  problemFormat,
});
const endExercise = (sessionId: number, format: EndFormat): Promise<unknown> =>
  regularCaller().endExercise(endInput(sessionId, format));
const startFormat = async (format: EndFormat): Promise<EndExercise> =>
  endExerciseDisplay.parse(await regularCaller().startExercise({ ...locationOnly(), problemFormat: format }));
const completeFormat = async (exercise: EndExercise, format: EndFormat): Promise<void> => {
  await (format === 'regular'
    ? expect(
        regularCaller().submitRegularExercise({
          ...locationOnly(),
          sessionId: exercise.sessionId,
          requestId: `complete-${exercise.sessionId}`,
          context: { problemType: 'executionResult', traceItemIndex: 0 },
          isCorrect: true,
        })
      ).resolves.toMatchObject({ completed: true })
    : expect(
        caller.submitExercise(await submission(exercise.sessionId, await modelAnswers(exercise.sessionId)))
      ).resolves.toMatchObject({ status: 'correct' }));
};
const nextFormat = async (exercise: EndExercise, format: EndFormat): Promise<EndExercise> =>
  endExerciseDisplay.parse(await regularCaller().nextExercise(endInput(exercise.sessionId, format)));
const endedRecord = (id: number): unknown => sqlite.prepare('SELECT * FROM ExerciseSession WHERE id = ?').get(id);

test.each<EndFormat>(['regular', 'fillInBlank'])(
  'explicit End %s preserves refresh and history but starts fresh once dismissed',
  async (format) => {
    const normal = db
      .insert(problemSessions)
      .values({
        userId: 'student',
        courseId: 'test',
        lectureId: 'test',
        problemId: 'fillInBlank2',
        problemVariablesSeed: 'ordinary-end-isolation',
        problemType: 'fillInBlank',
        traceItemIndex: 0,
      })
      .returning()
      .get()!;
    db.insert(problemSubmissions)
      .values({
        sessionId: normal.id,
        problemType: 'fillInBlank',
        traceItemIndex: 0,
        elapsedMilliseconds: 7,
        isCorrect: true,
        code: 'historical submission',
      })
      .run();
    const ordinaryBefore = normalRows();
    const first = await startFormat(format);
    const otherFormat = format === 'regular' ? 'fillInBlank' : 'regular';
    const other = await startFormat(otherFormat);
    await completeFormat(first, format);
    expect(await startFormat(format)).toMatchObject({
      sessionId: first.sessionId,
      completed: true,
    });
    const completedAt = completion(first.sessionId);
    const submissionsBefore = exerciseRows().submissions;
    await expect(endExercise(first.sessionId, format)).resolves.toEqual({ status: 'ended' });
    const dismissed = endedRecord(first.sessionId);
    expect(dismissed).toMatchObject({ completedAt, endedAt: expect.any(Number) });
    vi.setSystemTime(Date.now() + 100);
    await Promise.all([endExercise(first.sessionId, format), endExercise(first.sessionId, format)]);
    expect(endedRecord(first.sessionId)).toEqual(dismissed);
    const [fresh, duplicate] = await Promise.all([startFormat(format), startFormat(format)]);
    expect(fresh).toEqual(duplicate);
    expect(fresh.sessionId).not.toBe(first.sessionId);
    expect(fresh).toMatchObject({ completed: false, problemId: first.problemId });
    expect(await startFormat(otherFormat)).toEqual(other);
    expect(exerciseRows().sessions).toHaveLength(3);
    expect(exerciseRows().submissions).toEqual(submissionsBefore);
    expect(normalRows()).toEqual(ordinaryBefore);
  }
);

test.each<EndFormat>(['regular', 'fillInBlank'])(
  'explicit End %s establishes a boundary and rejects stale Next and submissions',
  async (format) => {
    const a = await startFormat(format);
    await completeFormat(a, format);
    const b = await nextFormat(a, format);
    await completeFormat(b, format);
    await endExercise(b.sessionId, format);
    const before = exerciseRows();
    for (const old of [a, b]) {
      await expect(nextFormat(old, format)).rejects.toMatchObject({ code: 'CONFLICT' });
    }
    if (format === 'regular') {
      await expect(
        regularCaller().submitRegularExercise({
          ...locationOnly(),
          sessionId: b.sessionId,
          requestId: 'after-end',
          context: { problemType: 'executionResult', traceItemIndex: 0 },
          isCorrect: true,
        })
      ).rejects.toMatchObject({ code: 'CONFLICT' });
      await expect(
        regularCaller().switchRegularExerciseToStep({ ...locationOnly(), sessionId: b.sessionId })
      ).rejects.toMatchObject({ code: 'CONFLICT' });
    } else {
      await expect(
        caller.submitExercise(await submission(b.sessionId, await modelAnswers(b.sessionId)))
      ).rejects.toMatchObject({
        code: 'CONFLICT',
      });
    }
    expect(exerciseRows()).toEqual(before);
    const fresh = await startFormat(format);
    expect([a.sessionId, b.sessionId]).not.toContain(fresh.sessionId);
    expect(fresh.completed).toBe(false);
  }
);

test.each<EndFormat>(['regular', 'fillInBlank'])(
  'explicit End %s arriving after Next never closes its successor',
  async (format) => {
    const a = await startFormat(format);
    await completeFormat(a, format);
    const b = await nextFormat(a, format);
    const successorBefore = endedRecord(b.sessionId);
    await endExercise(a.sessionId, format);
    await endExercise(a.sessionId, format);
    expect(await startFormat(format)).toEqual(b);
    expect(endedRecord(b.sessionId)).toEqual(successorBefore);
    expect(exerciseRows().sessions).toHaveLength(2);
  }
);

test('explicit End validates ownership and unfinished state without changing history', async () => {
  const pending = await startRegular();
  const beforePending = exerciseRows();
  await expect(endExercise(pending.sessionId, 'regular')).rejects.toMatchObject({
    code: 'CONFLICT',
  });
  expect(exerciseRows()).toEqual(beforePending);
  expect(await startRegular()).toEqual(pending);
  await submitRegular(pending, 'complete-end-auth', true);
  const before = exerciseRows();
  auth.userId = 'other';
  await expect(endExercise(pending.sessionId, 'regular')).rejects.toMatchObject({
    code: 'UNAUTHORIZED',
  });
  auth.userId = 'student';
  await expect(endExercise(pending.sessionId, 'fillInBlank')).rejects.toMatchObject({
    code: 'UNAUTHORIZED',
  });
  await expect(
    regularCaller().endExercise({ ...endInput(pending.sessionId, 'regular'), lectureId: 'other' })
  ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  await expect(
    regularCaller().endExercise({ ...endInput(pending.sessionId, 'regular'), courseId: 'missing' })
  ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await expect(endExercise(999_999, 'regular')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  expect(exerciseRows()).toEqual(before);
  await endExercise(pending.sessionId, 'regular');
  const ended = exerciseRows();
  auth.userId = 'other';
  await expect(endExercise(pending.sessionId, 'regular')).rejects.toMatchObject({
    code: 'UNAUTHORIZED',
  });
  expect(exerciseRows()).toEqual(ended);
});

test('explicit End succeeds without candidate generation after exhausting the bank and reloading', async () => {
  const first = await start();
  await completeFormat(first, 'fillInBlank');
  offerGenerated();
  await expect(regularCaller().nextExercise(endInput(first.sessionId, 'fillInBlank'))).resolves.toEqual({
    status: 'noProblems',
  });
  expect(await start()).toMatchObject({ sessionId: first.sessionId, completed: true });
  await endExercise(first.sessionId, 'fillInBlank');
  const ended = exerciseRows();
  await expect(caller.startExercise(locationOnly())).resolves.toEqual({ status: 'noProblems' });
  expect(exerciseRows()).toEqual(ended);
  offerGenerated('fillInBlank2');
  const fresh = await start();
  expect(fresh.sessionId).not.toBe(first.sessionId);
});

test.each([
  { verdict: 'correct', answers: ['1 + x'] },
  { verdict: 'incorrect', answers: ['x'] },
] as const)(
  'explicit End sent right after a submission waits for its $verdict verdict',
  async ({ verdict, answers }) => {
    const first = await start();
    const submitted = await submission(first.sessionId, [...answers]);
    const [, outcome] = await Promise.all([
      caller.submitExercise({ ...submitted, status: verdict }),
      endExercise(first.sessionId, 'fillInBlank').then(
        (value) => ({ value }),
        (error: unknown) => ({ error })
      ),
    ]);
    if (verdict === 'correct') {
      expect(outcome).toEqual({ value: { status: 'ended' } });
      expect(endedRecord(first.sessionId)).toMatchObject({
        completedAt: expect.any(Number),
        endedAt: expect.any(Number),
      });
      const fresh = await start();
      expect(fresh.sessionId).not.toBe(first.sessionId);
    } else {
      expect(outcome).toMatchObject({ error: { code: 'CONFLICT' } });
      expect(await start()).toMatchObject({ sessionId: first.sessionId, completed: false });
    }
    expect(exerciseRows().submissions).toHaveLength(1);
  }
);

test('explicit End refuses expired sessions and preserves unfinished step resume', async () => {
  const regular = await startRegular();
  const stepped = await regularCaller().switchRegularExerciseToStep({
    ...locationOnly(),
    sessionId: regular.sessionId,
  });
  await expect(endExercise(regular.sessionId, 'regular')).rejects.toMatchObject({
    code: 'CONFLICT',
  });
  expect(await startRegular()).toEqual({ ...stepped, programTemplate: expect.any(String) });
  sqlite.prepare('UPDATE ExerciseSession SET createdAt = 0 WHERE id = ?').run(regular.sessionId);
  vi.setSystemTime(new Date('2026-07-15T12:00:00+09:00'));
  const expired = exerciseRows();
  await expect(endExercise(regular.sessionId, 'regular')).rejects.toMatchObject({
    code: 'NOT_FOUND',
  });
  expect(exerciseRows()).toEqual(expired);
});

test('explicit End reentry avoids the preceding candidate when alternatives exist', async () => {
  offerGenerated('fillInBlank1', 'fillInBlank2');
  const first = await start();
  await completeFormat(first, 'fillInBlank');
  await endExercise(first.sessionId, 'fillInBlank');
  const second = await start();
  expect(second.problemId).not.toBe(first.problemId);
  expect(second.completed).toBe(false);
});

test('bugFix API accepts the format and reports an empty configuration', async () => {
  offerGenerated();
  await expect(regularCaller().startExercise({ ...locationOnly(), problemFormat: 'bugFix' })).resolves.toEqual({
    status: 'noProblems',
  });
  expect(exerciseRows()).toEqual({ sessions: [], submissions: [] });
});

function selectBugFixture(id: 'fillInBlank1' | 'multiObject1Blank'): string {
  offerGenerated(id);
  return removeBlankMarkers(blankPrograms[id]).trim();
}

const startBug = async (): Promise<Exercise> =>
  asExercise(await regularCaller().startExercise({ ...locationOnly(), problemFormat: 'bugFix' }));
const submitBug = async (sessionId: number, code: string, extra: Record<string, unknown> = {}): Promise<unknown> =>
  regularCaller().submitExercise({
    ...locationOnly(),
    sessionId,
    code,
    problemFormat: 'bugFix',
    ...extra,
  });

test.each(['fillInBlank1', 'multiObject1Blank'] as const)(
  'bugFix for %s is retryable and exact full-source repair completes only its own session',
  async (id) => {
    const correctProgram = selectBugFixture(id);
    const model = await instantiateProblem(id, 'fixture');
    const normal = db
      .insert(problemSessions)
      .values({
        userId: 'student',
        courseId: 'test',
        lectureId: 'test',
        problemId: 'test1',
        problemVariablesSeed: 'bug-isolation',
        problemType: 'executionResult',
        traceItemIndex: 0,
      })
      .returning()
      .get()!;
    db.insert(problemSubmissions)
      .values({
        sessionId: normal.id,
        problemType: 'executionResult',
        traceItemIndex: 0,
        elapsedMilliseconds: 19,
        isCorrect: false,
      })
      .run();
    const ordinaryBefore = normalRows();
    const blank = await start();
    const regular = await startRegular();
    const [bug, duplicate] = await Promise.all([startBug(), startBug()]);
    expect(duplicate).toEqual(bug);
    expect(new Set([blank.sessionId, regular.sessionId, bug.sessionId]).size).toBe(3);
    expect(bug).toMatchObject({
      problemFormat: 'bugFix',
      problemId: id,
      displayProgram: expect.any(String),
      finalBoard: model.finalBoard,
      finalTurtles: model.finalTurtles,
    });
    expect(Object.keys(bug).toSorted()).toEqual(
      [
        'completed',
        'displayProgram',
        'finalBoard',
        'finalTurtles',
        'problemFormat',
        'problemId',
        'sessionId',
      ].toSorted()
    );
    const wrong = await submitBug(bug.sessionId, bug.displayProgram);
    expect(wrong).toMatchObject({ status: 'incorrect' });
    expect(completion(bug.sessionId)).toBeNull();
    expect(await startBug()).toEqual(bug);
    const code = `  \n${correctProgram}\n  `;
    expect(await submitBug(bug.sessionId, code)).toMatchObject({ status: 'correct' });
    const history = sqlite.prepare('SELECT code, status, answers FROM ExerciseSubmission ORDER BY id').all();
    expect(history).toEqual([
      { code: bug.displayProgram, status: 'incorrect', answers: null },
      { code, status: 'correct', answers: null },
    ]);
    expect(await startBug()).toMatchObject({ sessionId: bug.sessionId, completed: true });
    await submitBug(bug.sessionId, code);
    expect(sqlite.prepare('SELECT code, status, answers FROM ExerciseSubmission ORDER BY id').all()).toEqual(history);
    const nextInput = { ...locationOnly(), sessionId: bug.sessionId, problemFormat: 'bugFix' };
    const [next, replay] = await Promise.all([
      regularCaller().nextExercise(nextInput),
      regularCaller().nextExercise(nextInput),
    ]);
    expect(replay).toEqual(next);
    expect(next).toMatchObject({ problemFormat: 'bugFix', completed: false });
    expect(next.sessionId).not.toBe(bug.sessionId);
    expect(await startBug()).toEqual(next);
    expect(await start()).toEqual(blank);
    expect(await startRegular()).toEqual(regular);
    expect(normalRows()).toEqual(ordinaryBefore);
  }
);

test('bugFix rejects wrong ownership, location, format and expired attempts without changing history', async () => {
  const correctProgram = selectBugFixture('fillInBlank1');
  const bug = await startBug();
  const blank = await start();
  const before = exerciseRows();
  auth.userId = 'other';
  await expect(submitBug(bug.sessionId, correctProgram)).rejects.toMatchObject({
    code: 'UNAUTHORIZED',
  });
  auth.userId = 'student';
  for (const extra of [{ lectureId: 'other' }, { courseId: 'tuBeginner1' }, { problemFormat: 'fillInBlank' }]) {
    await expect(submitBug(bug.sessionId, correctProgram, extra)).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
  }
  await expect(
    caller.submitExercise({
      ...locationOnly(),
      sessionId: bug.sessionId,
      code: correctProgram,
    })
  ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  await expect(submitBug(blank.sessionId, correctProgram)).rejects.toMatchObject({
    code: 'UNAUTHORIZED',
  });
  for (const extra of [{ courseId: 'missing' }, { lectureId: 'missing' }]) {
    await expect(submitBug(bug.sessionId, correctProgram, extra)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  }
  await expect(
    regularCaller().submitRegularExercise({
      ...locationOnly(),
      sessionId: bug.sessionId,
      requestId: 'cross-format',
      context: { problemType: 'executionResult', traceItemIndex: 0 },
      isCorrect: true,
    })
  ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  await expect(
    regularCaller().nextExercise({
      ...locationOnly(),
      sessionId: bug.sessionId,
      problemFormat: 'fillInBlank',
    })
  ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  expect(exerciseRows()).toEqual(before);
  sqlite.prepare('UPDATE ExerciseSession SET createdAt = 0 WHERE id = ?').run(bug.sessionId);
  vi.setSystemTime(new Date('2026-07-15T12:00:00+09:00'));
  const expired = exerciseRows();
  await expect(submitBug(bug.sessionId, correctProgram)).rejects.toMatchObject({
    code: 'NOT_FOUND',
  });
  expect(exerciseRows()).toEqual(expired);
});

test('generated practice runs in isolation, rejects withdrawn attempts, redirects to remaining options or lecture, and preserves submissions', async () => {
  practice.fillInBlank = ['practiceGenerated1', 'practiceGenerated2'];
  practice.bugFix = ['practiceGenerated1'];
  const normal = db
    .insert(problemSessions)
    .values({
      userId: 'student',
      courseId: 'test',
      lectureId: 'test',
      problemId: 'test1',
      problemVariablesSeed: 'generated-practice-isolation',
      problemType: 'executionResult',
      traceItemIndex: 0,
    })
    .returning()
    .get()!;
  const normalBefore = normalRows();
  const challengeBlank = await start();

  const blankPractice = asExercise(
    await runtimeCaller.mutation('startExercise', {
      ...locationOnly(),
      learningMode: 'practice',
      problemFormat: 'fillInBlank',
    })
  );
  expect(['practiceGenerated1', 'practiceGenerated2']).toContain(blankPractice.problemId);
  expect(blankPractice.sessionId).not.toBe(challengeBlank.sessionId);

  const wrongSubmission = await runtimeCaller.mutation('submitExercise', {
    ...locationOnly(),
    learningMode: 'practice',
    problemFormat: 'fillInBlank',
    sessionId: blankPractice.sessionId,
    code: 'class Main { public static void main(String[] args) {} }',
  });
  expect(wrongSubmission).toMatchObject({ status: 'incorrect' });

  // Challenge cannot submit against a practice session.
  await expect(
    caller.submitExercise({
      ...locationOnly(),
      sessionId: blankPractice.sessionId,
      code: removeBlankMarkers(blankPrograms.fillInBlank1).trim(),
    })
  ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });

  // Withdraw fillInBlank during the open attempt; keep regular and bugFix.
  practice.fillInBlank = [];
  const submissionsBeforeWithdrawal = exerciseRows().submissions;
  await expect(
    runtimeCaller.mutation('submitExercise', {
      ...locationOnly(),
      learningMode: 'practice',
      problemFormat: 'fillInBlank',
      sessionId: blankPractice.sessionId,
      code: removeBlankMarkers(blankPrograms.fillInBlank1).trim(),
    })
  ).rejects.toMatchObject({ data: { code: 'CONFLICT' } });
  expect(exerciseRows().submissions).toEqual(submissionsBeforeWithdrawal);

  const { default: practicePage } =
    await import('../../src/app/(withAuth)/courses/[courseId]/lectures/[lectureId]/practice/page');
  const openPractice = practicePage as unknown as (props: {
    params: Promise<Location>;
    searchParams?: Promise<{ format?: string }>;
  }) => Promise<ReactNode>;

  await expect(
    openPractice({ params: Promise.resolve(locationOnly()), searchParams: Promise.resolve({ format: 'fillInBlank' }) })
  ).rejects.toThrow('NEXT_REDIRECT:/courses/test/lectures/test/practice');

  const remainingPage = await openPractice({ params: Promise.resolve(locationOnly()) });
  expect(
    z
      .object({
        props: z.object({
          availableFormats: z.array(z.string()),
          initialFormat: z.string().optional(),
        }),
      })
      .parse(remainingPage).props
  ).toEqual({ availableFormats: ['regular', 'bugFix'], initialFormat: undefined });

  // Remaining generated practice format (bugFix) works end-to-end (submit, complete, next, end).
  const bugPractice = asExercise(
    await runtimeCaller.mutation('startExercise', {
      ...locationOnly(),
      learningMode: 'practice',
      problemFormat: 'bugFix',
    })
  );
  expect(bugPractice.problemId).toBe('practiceGenerated1');
  const correctBugCode = removeBlankMarkers(blankPrograms.fillInBlank1).trim();
  expect(
    await runtimeCaller.mutation('submitExercise', {
      ...locationOnly(),
      learningMode: 'practice',
      problemFormat: 'bugFix',
      sessionId: bugPractice.sessionId,
      code: correctBugCode,
    })
  ).toMatchObject({ status: 'correct' });
  const nextBug = asExercise(
    await runtimeCaller.mutation('nextExercise', {
      ...locationOnly(),
      learningMode: 'practice',
      problemFormat: 'bugFix',
      sessionId: bugPractice.sessionId,
    })
  );
  expect(nextBug.sessionId).not.toBe(bugPractice.sessionId);
  expect(
    await runtimeCaller.mutation('submitExercise', {
      ...locationOnly(),
      learningMode: 'practice',
      problemFormat: 'bugFix',
      sessionId: nextBug.sessionId,
      code: correctBugCode,
    })
  ).toMatchObject({ status: 'correct' });
  await expect(
    runtimeCaller.mutation('endExercise', {
      ...locationOnly(),
      learningMode: 'practice',
      problemFormat: 'bugFix',
      sessionId: nextBug.sessionId,
    })
  ).resolves.toEqual({ status: 'ended' });

  // Withdraw all remaining practice formats -> stale practice routes redirect to the lecture while keeping history.
  practice.regular = [];
  practice.bugFix = [];
  await expect(openPractice({ params: Promise.resolve(locationOnly()) })).rejects.toThrow(
    'NEXT_REDIRECT:/courses/test/lectures/test'
  );
  await expect(
    openPractice({ params: Promise.resolve(locationOnly()), searchParams: Promise.resolve({ format: 'bugFix' }) })
  ).rejects.toThrow('NEXT_REDIRECT:/courses/test/lectures/test');
  expect(
    sqlite.prepare('SELECT COUNT(*) AS count FROM ExerciseSubmission WHERE sessionId = ?').get(blankPractice.sessionId)
  ).toEqual({ count: 1 });
  expect(await start()).toEqual(challengeBlank);
  expect(normalRows()).toEqual(normalBefore);
  expect(normal.id).toBeGreaterThan(0);
});

test('challenge menu and router share one eligibility rule across owners, periods, completion awaiting end, and resume policies', async () => {
  const { getAvailableExerciseFormats } =
    await import('../../src/infrastructures/trpcBackend/routers/exerciseEligibility');
  const { default: challengePage } =
    await import('../../src/app/(withAuth)/courses/[courseId]/lectures/[lectureId]/challenge/page');
  const openChallenge = challengePage as unknown as (props: {
    params: Promise<Location>;
    searchParams?: Promise<{ format?: string }>;
  }) => Promise<ReactNode>;

  // Start and complete fillInBlank (awaiting explicit end), start unfinished regular on checking course (`availableProgram`),
  // and start unfinished regular on university course (`currentList`).
  const blank = await start();
  await completeFormat(blank, 'fillInBlank');
  const checkingRegular = await startRegular();
  const uniLocation = { courseId: 'tuBeginner1', lectureId: 'lecture1' };
  const uniRegular = await regularCaller().startExercise({ ...uniLocation, problemFormat: 'regular' });
  expect(uniRegular.problemFormat).toBe('regular');

  // Empty all challenge banks on both courses.
  offerGenerated();
  challenge.regular = [];
  beginner1Challenge.regular = [];

  // Owner on checking course (`availableProgram`) sees both regular (saved) and fillInBlank (completed awaiting end).
  expect(getAvailableExerciseFormats({ userId: 'student', ...locationOnly(), mode: 'challenge' })).toEqual([
    'regular',
    'fillInBlank',
  ]);
  const ownerPage = await openChallenge({ params: Promise.resolve(locationOnly()) });
  expect(
    z.object({ props: z.object({ availableFormats: z.array(z.string()) }) }).parse(ownerPage).props.availableFormats
  ).toEqual(['regular', 'fillInBlank']);
  await expect(
    openChallenge({ params: Promise.resolve(locationOnly()), searchParams: Promise.resolve({ format: 'bugFix' }) })
  ).rejects.toThrow('NEXT_REDIRECT:/courses/test/lectures/test/challenge');
  expect(await start()).toMatchObject({ sessionId: blank.sessionId, completed: true });
  expect(await startRegular()).toMatchObject({ sessionId: checkingRegular.sessionId });

  // Owner on university course (`currentList`) does NOT see regular once withdrawn from current list, while keeping configured formats.
  expect(getAvailableExerciseFormats({ userId: 'student', ...uniLocation, mode: 'challenge' })).toEqual([
    'fillInBlank',
    'bugFix',
  ]);
  await expect(regularCaller().startExercise({ ...uniLocation, problemFormat: 'regular' })).resolves.toEqual({
    status: 'noProblems',
  });

  // LecturePage uses the same eligibility rule for its rendered challenge trigger.
  const { default: lecturePage } =
    await import('../../src/app/(withAuth)/courses/[courseId]/lectures/[lectureId]/page');
  const openLecture = lecturePage as unknown as (props: { params: Promise<Location> }) => Promise<ReactNode>;
  const ownerLecture = await openLecture({ params: Promise.resolve(locationOnly()) });
  expect(
    z.object({ props: z.object({ availableChallengeFormats: z.array(z.string()) }) }).parse(ownerLecture).props
      .availableChallengeFormats
  ).toEqual(['regular', 'fillInBlank']);

  // Another learner sees neither saved challenge on the empty bank and is redirected to the lecture.
  auth.userId = 'other';
  expect(getAvailableExerciseFormats({ userId: 'other', ...locationOnly(), mode: 'challenge' })).toEqual([]);
  const otherLecture = await openLecture({ params: Promise.resolve(locationOnly()) });
  expect(
    z.object({ props: z.object({ availableChallengeFormats: z.array(z.string()) }) }).parse(otherLecture).props
      .availableChallengeFormats
  ).toEqual([]);
  await expect(openChallenge({ params: Promise.resolve(locationOnly()) })).rejects.toThrow(
    'NEXT_REDIRECT:/courses/test/lectures/test'
  );
  await expect(caller.startExercise(locationOnly())).resolves.toEqual({ status: 'noProblems' });

  // Explicit End removes the completed fillInBlank session from both menu and router.
  auth.userId = 'student';
  await endExercise(blank.sessionId, 'fillInBlank');
  expect(getAvailableExerciseFormats({ userId: 'student', ...locationOnly(), mode: 'challenge' })).toEqual(['regular']);
  await expect(
    openChallenge({ params: Promise.resolve(locationOnly()), searchParams: Promise.resolve({ format: 'fillInBlank' }) })
  ).rejects.toThrow(`NEXT_REDIRECT:/courses/${locationOnly().courseId}/lectures/${locationOnly().lectureId}/challenge`);
  const remainingPage = await openChallenge({ params: Promise.resolve(locationOnly()) });
  expect(
    z.object({ props: z.object({ availableFormats: z.array(z.string()) }) }).parse(remainingPage).props.availableFormats
  ).toEqual(['regular']);
  await expect(caller.startExercise(locationOnly())).resolves.toEqual({ status: 'noProblems' });

  // Rolling over the learning period removes the remaining saved regular challenge for both menu and router.
  sqlite.prepare('UPDATE ExerciseSession SET createdAt = 0 WHERE id = ?').run(checkingRegular.sessionId);
  vi.setSystemTime(new Date('2026-07-15T12:00:00+09:00'));
  expect(getAvailableExerciseFormats({ userId: 'student', ...locationOnly(), mode: 'challenge' })).toEqual([]);
  await expect(openChallenge({ params: Promise.resolve(locationOnly()) })).rejects.toThrow(
    `NEXT_REDIRECT:/courses/${locationOnly().courseId}/lectures/${locationOnly().lectureId}`
  );
  await expect(regularCaller().startExercise({ ...locationOnly(), problemFormat: 'regular' })).resolves.toEqual({
    status: 'noProblems',
  });
});
