import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

import { migrate } from 'drizzle-orm/node-sqlite/migrator';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { z } from 'zod';

import { type ProblemSession, type ProblemSubmission, users } from '../../db/schema';
import type { db as databaseClient } from '../../src/infrastructures/database';
import type { BackendRouter } from '../../src/infrastructures/trpcBackend/routers';
import type { CourseManifest } from '../../src/problems/courses/manifest';
import { gradeFillInBlankCode } from '../../src/problems/fillInBlank/grade';
import { generatedProblemSchema, type GeneratedProblemSnapshot } from '../../src/problems/generation/snapshot';
import type { ChallengeFormat } from '../../src/problems/generation/types';
import { manifestSessionCourse } from '../helpers/manifestSessionCourse';
import { nodeRunner } from '../helpers/nodeProblems';

const auth = vi.hoisted(() => ({ userId: 'learner' }));
vi.mock('../../src/utils/sessionOnNode', () => ({
  getSessionOnNode: async () => ({ superTokensUserId: auth.userId }),
}));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('@/app/utils/withAuth', () => ({
  withAuthorizationOnServer: (page: (props: unknown) => unknown) => (params: unknown) =>
    page({ params, searchParams: {}, session: { superTokensUserId: auth.userId } }),
}));
vi.mock('../../src/app/(withAuth)/courses/[courseId]/lectures/[lectureId]/problems/[problemId]/pageOnClient', () => ({
  ProblemPageOnClient: () => {},
}));

const location = { courseId: manifestSessionCourse.id, lectureId: 'movement' };
const sourceId = manifestSessionCourse.id + '-corner';
const manifestModule = '../../src/problems/courses/registeredCourses';
const pageSchema = z.object({
  props: z.object({
    mainEntry: z.object({ program: z.string() }),
    lastSubmittedCode: z.string().nullish(),
    initialProblemSession: z.object({
      id: z.number(),
      problemId: z.string(),
      problemType: z.string(),
      problemVariablesSeed: z.string(),
      generatedProblem: z.string().nullable(),
    }),
  }),
});
type EntryPage = z.infer<typeof pageSchema>['props'];
let directory: string;
let db: typeof databaseClient;
let caller: ReturnType<BackendRouter['createCaller']>;

beforeAll(() => {
  mkdirSync('.tmp', { recursive: true });
  directory = mkdtempSync(resolve('.tmp/manifest-sessions-'));
  vi.stubEnv('DATABASE_URL', `file:${directory}/sessions.sqlite3`);
});
beforeEach(async () => {
  vi.resetModules();
  register(manifestSessionCourse);
  await connect();
  migrate(db, { migrationsFolder: 'drizzle' });
  db.$client.exec(
    'DELETE FROM ExerciseSubmission; DELETE FROM ExerciseSession; DELETE FROM ProblemSubmission; DELETE FROM ProblemSession; DELETE FROM User'
  );
  db.insert(users)
    .values([
      { id: 'learner', displayName: 'Learner' },
      { id: 'second', displayName: 'Second' },
    ])
    .run();
  auth.userId = 'learner';
});
afterEach(() => {
  db.$client.close();
  vi.doUnmock(manifestModule);
  vi.useRealTimers();
});
afterAll(() => {
  rmSync(directory, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

test('concurrent opens share a session; retries and other learners keep independent progress', async () => {
  const [repair, simultaneous] = await Promise.all([open('bugFix'), open('bugFix')]);
  expect(repair.initialProblemSession.problemVariablesSeed).toBe('seed-for-corner-repair');
  expect(simultaneous.initialProblemSession.id).toBe(repair.initialProblemSession.id);
  const blank = await open('fillInBlank');
  const regular = await open('regular');
  expect(new Set([repair, blank, regular].map((page) => page.initialProblemSession.id)).size).toBe(3);
  const snapshot = await generate(repair, 'bugFix');
  await admit(repair, 'bugFix', snapshot);
  await report(repair, 'bugFix', snapshot.displayProgram, false);
  db.$client.close();
  vi.resetModules();
  await connect();
  const resumed = await open('bugFix');
  expect(resumed.initialProblemSession.id).toBe(repair.initialProblemSession.id);
  expect(resumed.lastSubmittedCode).toBe(snapshot.displayProgram);
  expect(generatedProblemSchema.parse(JSON.parse(resumed.initialProblemSession.generatedProblem!))).toEqual(snapshot);
  expect(history(repair)?.completedAt).toBeNull();
  expect(history(repair)).toMatchObject({ submissions: [{ code: snapshot.displayProgram, isCorrect: false }] });
  await report(resumed, 'bugFix', regular.mainEntry.program, true);
  const completed = history(repair);
  expect(completed?.completedAt).toBeInstanceOf(Date);
  expect(completed?.submissions.map(({ isCorrect }) => isCorrect)).toEqual([false, true]);
  expect(history(blank)?.completedAt).toBeNull();
  expect(history(regular)?.completedAt).toBeNull();

  auth.userId = 'second';
  const independent = await open('bugFix');
  expect(independent.initialProblemSession.id).not.toBe(repair.initialProblemSession.id);
  expect(await generate(independent, 'bugFix')).toEqual(snapshot);
  expect(history(independent)?.completedAt).toBeNull();
  expect(history(independent)?.submissions).toEqual([]);
});

test('changing format under a published ID starts a compatible session and preserves prior work', async () => {
  const first = await open('fillInBlank');
  const snapshot = await generate(first, 'fillInBlank');
  await admit(first, 'fillInBlank', snapshot);
  const before = history(first);
  db.$client.close();
  vi.resetModules();
  register({
    ...manifestSessionCourse,
    lectures: manifestSessionCourse.lectures.map((lecture) => ({
      ...lecture,
      main: [{ key: 'corner', format: 'bugFix', id: sourceId + '-fillInBlank' }],
    })),
  });
  await connect();
  await expect(report(first, 'fillInBlank', snapshot.displayProgram, false)).rejects.toMatchObject({
    code: 'CONFLICT',
  });
  const second = await open('fillInBlank');
  expect(second.initialProblemSession.problemType).toBe('bugFix');
  expect(second.initialProblemSession.generatedProblem).toBeNull();
  expect(history(first)).toEqual(before);
});

test('a repair still grades against its admitted target after a course source edit', async () => {
  const page = await open('bugFix');
  const saved = await generate(page, 'bugFix');
  await admit(page, 'bugFix', saved);
  db.$client.close();
  vi.resetModules();
  const [lecture] = manifestSessionCourse.lectures;
  register({
    ...manifestSessionCourse,
    lectures: [{ ...lecture, problems: { ...lecture.problems, corner: lecture.problems.straight } }],
  });
  await connect();
  const resumed = await open('bugFix');
  expect(resumed.initialProblemSession.id).toBe(page.initialProblemSession.id);
  expect(resumed.mainEntry.program).toBe(lecture.problems.straight.program);
  const snapshot = generatedProblemSchema.parse(JSON.parse(resumed.initialProblemSession.generatedProblem!));
  expect(snapshot).toEqual(saved);
  const wrong = await gradeFillInBlankCode(nodeRunner, snapshot, resumed.mainEntry.program);
  const correct = await gradeFillInBlankCode(nodeRunner, snapshot, page.mainEntry.program);
  expect(wrong.status).toBe('incorrect');
  expect(correct.status).toBe('correct');
  await report(resumed, 'bugFix', page.mainEntry.program, correct.status === 'correct');
  expect(history(resumed)?.completedAt).toBeInstanceOf(Date);
});

test('two distinct admission payloads race to a single persisted winner', async () => {
  const page = await open('fillInBlank');
  const first = await generate(page, 'fillInBlank');
  let second = first;
  for (let attempt = 0; second.displayProgram === first.displayProgram && attempt < 32; attempt++) {
    second = await generate(page, 'fillInBlank', String(attempt));
  }
  expect(second.displayProgram).not.toBe(first.displayProgram);
  const [left, right] = await Promise.all([admit(page, 'fillInBlank', first), admit(page, 'fillInBlank', second)]);
  expect(left).toEqual(right);
  expect([first, second]).toContainEqual(left);
  const reopened = await open('fillInBlank');
  expect(JSON.parse(reopened.initialProblemSession.generatedProblem!)).toEqual(left);
  await report(page, 'fillInBlank', page.mainEntry.program, true);
  expect(history(page)?.submissions).toMatchObject([{ problemType: 'fillInBlank', isCorrect: true }]);
});

test.each(['fillInBlank', 'bugFix'] as const)(
  '%s admission rejects forged reports and transitions without writes',
  async (format) => {
    const page = await open(format);
    const alternate = format === 'fillInBlank' ? 'bugFix' : 'fillInBlank';
    const id = page.initialProblemSession.id;
    const before = history(page);
    await expect(traceCompletion(page)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(report(page, format, page.mainEntry.program, true)).rejects.toMatchObject({ code: 'CONFLICT' });
    const snapshot = await generate(page, format);
    await expect(admit(page, format, { ...snapshot, finalBoard: 'invalid' })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await expect(report(page, format, page.mainEntry.program, true)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(history(page)).toEqual(before);
    await admit(page, format, snapshot);
    const admitted = history(page);
    await expect(traceCompletion(page)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(report(page, alternate, page.mainEntry.program, true)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(report(page, format, page.mainEntry.program, true, sourceId + '-' + alternate)).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    for (const problemType of ['step', 'executionResult', alternate]) {
      await expect(
        caller.updateProblemSession({ id, problemType, traceItemIndex: 1, incrementalElapsedMilliseconds: 5 })
      ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    }
    auth.userId = 'second';
    await expect(admit(page, format, snapshot)).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    await expect(report(page, format, page.mainEntry.program, true)).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(history(page)).toEqual(admitted);
    auth.userId = 'learner';
    await caller.updateProblemSession({ id, incrementalElapsedMilliseconds: 8 });
    expect(history(page)).toMatchObject({ problemType: format, elapsedMilliseconds: 8 });
    db.$client.prepare("UPDATE ProblemSession SET generatedProblem = '{}' WHERE id = ?").run(id);
    const corrupted = history(page);
    await expect(report(page, format, page.mainEntry.program, true)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(history(page)).toEqual(corrupted);
  }
);

test('code reports cannot complete regular entries, and legitimate trace mode changes still work', async () => {
  const page = await open('regular');
  const before = history(page);
  await expect(report(page, 'fillInBlank', page.mainEntry.program, true)).rejects.toMatchObject({
    code: 'BAD_REQUEST',
  });
  for (const problemType of ['fillInBlank', 'bugFix']) {
    await expect(caller.updateProblemSession({ id: page.initialProblemSession.id, problemType })).rejects.toMatchObject(
      { code: 'BAD_REQUEST' }
    );
  }
  expect(history(page)).toEqual(before);
  await caller.updateProblemSession({ id: page.initialProblemSession.id, problemType: 'step', traceItemIndex: 1 });
  await expect(traceCompletion(page)).rejects.toMatchObject({ code: 'CONFLICT' });
  await traceCompletion(page, 'step');
  expect(history(page)?.completedAt).toBeInstanceOf(Date);
});

test('admission and grading cannot change a session from a previous learning period', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-07-02T23:59:59.999+09:00'));
  const page = await open('bugFix');
  const snapshot = await generate(page, 'bugFix');
  await admit(page, 'bugFix', snapshot);
  const before = history(page);
  vi.setSystemTime(new Date('2026-07-03T00:00:00+09:00'));
  await expect(admit(page, 'bugFix', snapshot)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await expect(report(page, 'bugFix', page.mainEntry.program, true)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await expect(
    caller.updateProblemSession({ id: page.initialProblemSession.id, incrementalElapsedMilliseconds: 4 })
  ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  expect(history(page)).toEqual(before);
});

test('the default lecture allocates no practice or challenge sessions', async () => {
  await open('regular');
  for (const learningMode of ['practice', 'challenge'] as const) {
    for (const problemFormat of ['regular', 'fillInBlank', 'bugFix'] as const) {
      await expectEmptyBank(learningMode, problemFormat);
    }
  }
  expect(await db.query.exerciseSessions.findMany()).toHaveLength(0);
});

test('an offer cannot move from practice to challenge even when both use the same source and format', async () => {
  db.$client.close();
  vi.resetModules();
  const bank = { fillInBlank: ['corner'] };
  register({
    ...manifestSessionCourse,
    lectures: manifestSessionCourse.lectures.map((lecture) => ({ ...lecture, practice: bank, challenge: bank })),
  });
  await connect();
  const input = { ...location, problemFormat: 'fillInBlank', generatesInBrowser: true } as const;
  const offer = await caller.startExercise({ ...input, learningMode: 'practice' });
  if (!('status' in offer) || offer.status !== 'generate') throw new Error('Expected a practice offer');
  const { generateConfirmation } = await import('../../src/problems/generation/confirm');
  const confirmation = generateConfirmation(offer);
  await expect(caller.startExercise({ ...input, learningMode: 'challenge', confirmation })).rejects.toMatchObject({
    code: 'CONFLICT',
  });
  expect(await db.query.exerciseSessions.findMany()).toHaveLength(0);
});

test('withdrawn generated practice prompts an open page to reload even when regular practice remains', async () => {
  db.$client.close();
  vi.resetModules();
  register({
    ...manifestSessionCourse,
    lectures: manifestSessionCourse.lectures.map((lecture) => ({
      ...lecture,
      practice: { regular: ['straight'], fillInBlank: ['corner'] },
    })),
  });
  await connect();
  const { finishGeneration } = await import('../helpers/finishGeneration');
  const input = {
    ...location,
    learningMode: 'practice',
    problemFormat: 'fillInBlank',
    generatesInBrowser: true,
  } as const;
  const { sessionId } = z.object({ sessionId: z.number() }).parse(await finishGeneration(caller.startExercise, input));
  const { getLecture } = await import('../../src/problems/courses/mainEntries');
  getLecture(location.courseId, location.lectureId)!.practice.fillInBlank.length = 0;
  await expect(
    caller.submitExercise({ ...input, sessionId, code: 'answer', status: 'incorrect' })
  ).rejects.toMatchObject({ code: 'CONFLICT' });
  await expect(caller.nextExercise({ ...input, sessionId })).rejects.toMatchObject({ code: 'CONFLICT' });
  await expect(
    caller.endExercise({ ...location, learningMode: 'practice', problemFormat: 'fillInBlank', sessionId })
  ).rejects.toMatchObject({ code: 'CONFLICT' });
});

test('each configured optional format selects its own bank and records the reported verdict without ordinary completions', async () => {
  const practice = {
    learningMode: 'practice',
    problemFormat: 'fillInBlank',
    candidate: 'straight',
  } as const;
  const challenge = {
    learningMode: 'challenge',
    problemFormat: 'bugFix',
    candidate: 'corner',
  } as const;
  db.$client.close();
  vi.resetModules();
  register({
    ...manifestSessionCourse,
    lectures: manifestSessionCourse.lectures.map((lecture) => ({
      ...lecture,
      practice: { fillInBlank: [practice.candidate] },
      challenge: { bugFix: [challenge.candidate] },
    })),
  });
  await connect();
  const { finishGeneration } = await import('../helpers/finishGeneration');
  const { sourcesById } = await import('../../src/problems/courses/mainEntries');
  for (const { learningMode, problemFormat, candidate } of [practice, challenge]) {
    const input = { ...location, learningMode, problemFormat, generatesInBrowser: true as const };
    const display = z.object({ sessionId: z.number(), problemId: z.string(), displayProgram: z.string() });
    const result = display.parse(await finishGeneration(caller.startExercise, input));
    expect(result.problemId).toBe(`${location.courseId}-${candidate}`);
    const code = sourcesById.get(result.problemId)!.program;
    expect(result.displayProgram).not.toBe(code);
    await caller.submitExercise({ ...input, sessionId: result.sessionId, code, status: 'correct' });
    expect(await caller.startExercise(input)).toMatchObject({ sessionId: result.sessionId, completed: true });
  }
  await expectEmptyBank('practice', 'regular');
  await expectEmptyBank('practice', 'bugFix');
  await expectEmptyBank('challenge', 'regular');
  await expectEmptyBank('challenge', 'fillInBlank');
  const sessions = await db.query.exerciseSessions.findMany({ with: { submissions: true } });
  expect(sessions).toHaveLength(2);
  for (const session of sessions) expect(session.submissions).toMatchObject([{ status: 'correct' }]);
  expect(await db.query.problemSessions.findMany()).toHaveLength(0);
});

async function expectEmptyBank(
  learningMode: 'practice' | 'challenge',
  problemFormat: 'regular' | ChallengeFormat
): Promise<void> {
  const locationAndMode = { ...location, learningMode };
  const request =
    problemFormat === 'regular'
      ? { ...locationAndMode, problemFormat, tracesInBrowser: true as const }
      : { ...locationAndMode, problemFormat, generatesInBrowser: true as const };
  await expect(caller.startExercise(request)).resolves.toEqual({ status: 'noProblems' });
}

function register(course: CourseManifest): void {
  vi.doMock(manifestModule, () => ({ bindCourses: () => [course] }));
}

async function connect(): Promise<void> {
  ({ db } = await import('../../src/infrastructures/database'));
  const { backendRouter } = await import('../../src/infrastructures/trpcBackend/routers');
  caller = backendRouter.createCaller({
    req: new Request('http://localhost/api/trpc', { headers: { Cookie: 'sAccessToken=test' } }),
    resHeaders: new Headers(),
    info: {} as never,
  });
}

async function open(format: 'regular' | ChallengeFormat): Promise<EntryPage> {
  const { default: route } =
    await import('../../src/app/(withAuth)/courses/[courseId]/lectures/[lectureId]/problems/[problemId]/page');
  const openPage = route as unknown as (params: {
    courseId: string;
    lectureId: string;
    problemId: string;
  }) => Promise<unknown>;
  return pageSchema.parse(await openPage({ ...location, problemId: sourceId + '-' + format })).props;
}

async function generate(
  page: EntryPage,
  format: ChallengeFormat,
  seed = page.initialProblemSession.problemVariablesSeed
): Promise<GeneratedProblemSnapshot> {
  const { instantiateMainExercise } = await import('../../src/problems/generation/instantiate');
  return generatedProblemSchema.parse(
    instantiateMainExercise({
      kind: 'main',
      programTemplate: page.mainEntry.program,
      language: 'java',
      format,
      seed,
      selectors: [{ selector: 'call' }],
    })
  );
}

function admit(
  page: EntryPage,
  problemFormat: ChallengeFormat,
  snapshot: GeneratedProblemSnapshot
): Promise<GeneratedProblemSnapshot> {
  const { id: sessionId, problemId } = page.initialProblemSession;
  return caller.admitGeneratedProblem({ sessionId, problemId, problemFormat, snapshot });
}

function report(
  page: EntryPage,
  problemFormat: ChallengeFormat,
  code: string,
  isCorrect: boolean,
  problemId = page.initialProblemSession.problemId
): Promise<void> {
  return caller.createFillInBlankSubmission({
    sessionId: page.initialProblemSession.id,
    problemId,
    problemFormat,
    elapsedMilliseconds: 4,
    code,
    isCorrect,
  });
}

function traceCompletion(page: EntryPage, problemType = 'executionResult'): Promise<void> {
  return caller.createProblemSubmission({
    sessionId: page.initialProblemSession.id,
    problemType,
    traceItemIndex: problemType === 'step' ? 1 : 0,
    isCorrect: true,
    isCompleted: true,
    incrementalElapsedMilliseconds: 5,
  });
}

function history(page: EntryPage): (ProblemSession & { submissions: ProblemSubmission[] }) | undefined {
  return db.query.problemSessions
    .findFirst({
      where: { id: page.initialProblemSession.id },
      with: { submissions: { orderBy: { id: 'asc' } } },
    })
    .sync();
}
