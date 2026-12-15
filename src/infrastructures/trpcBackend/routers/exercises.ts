import { createHmac, randomBytes, randomUUID } from 'node:crypto';

import { TRPCError } from '@trpc/server';
import { and, asc, desc, eq, gt, gte, isNotNull, type SQL } from 'drizzle-orm';
import { z } from 'zod';

import { getLearningPeriodFilter } from '@/learningPeriod';
import { challengeBases } from '@/problems/catalog/java/definitions';
import { pythonChallengeBases } from '@/problems/catalog/python/definitions';
import { extractBlanks } from '@/problems/fillInBlank/blanks';
import type { ExerciseDisplay, JavaProblemPresentation } from '@/problems/fillInBlank/exerciseProblem';
import { GRADING_STAGE } from '@/problems/fillInBlank/gradingStage';
import { MAX_JAVA_PROGRAM_LENGTH } from '@/problems/fillInBlank/javaProgram';
import { type Confirmation, confirmationSchema, type GenerationOffer } from '@/problems/generation/offer';
import { generatedProblemSchema } from '@/problems/generation/snapshot';
import type { ChallengeFormat as JavaChallengeFormat } from '@/problems/generation/types';
import { getPracticeProblemIds, practiceIdToDefinition } from '@/problems/practice/definitions';
import {
  type CourseId,
  courseIdToLectureIds,
  courseIdToLectureIndexToExerciseProblemIds,
  courseIdToLectureIndexToProblemIds,
  getProblemProgram,
} from '@/problems/problemData';
import { courseIdOfPythonSession } from '@/problems/publicProblemPaths';
import { findPublicLecture, type PublicLecture } from '@/problems/publicProblems';
import type { RegularExerciseDisplay, RegularExerciseState } from '@/problems/regular/exerciseProblem';

import { type ExerciseSession, exerciseSessions, exerciseSubmissions } from '../../../../db/schema';
import { db } from '../../database';
import { authorize } from '../middlewares';
import { procedure } from '../trpc';

type ProblemFormat = JavaChallengeFormat | 'regular';
type LearningMode = 'challenge' | 'practice';
const learningModeSchema = z.enum(['challenge', 'practice']).default('challenge');
const challengeModeSchema = z.literal('challenge').default('challenge');
const locationSchema = z.object({ courseId: z.string(), lectureId: z.string() });
/**
 * Set by a page that traces the returned template itself. Optional only to tell a page opened before the browser
 * generated traces, which expects a traced problem, to reload: see `assertSentByCurrentPage`.
 */
const tracesInBrowserSchema = z.literal(true).optional();
/**
 * Set by a page that generates a blank or bug repair exercise from the offer the server returns. Optional only to tell
 * a page opened before the browser generated these exercises, which takes an offer for exhaustion, to reload: see
 * `assertSentByCurrentPage`.
 */
const generatesInBrowserSchema = z.literal(true).optional();
const startSchema = z.union([
  locationSchema
    .extend({
      problemFormat: z.literal('regular'),
      learningMode: learningModeSchema,
      tracesInBrowser: tracesInBrowserSchema,
    })
    .strict(),
  locationSchema.extend({
    problemFormat: z.enum(['fillInBlank', 'bugFix']).optional(),
    learningMode: challengeModeSchema,
    generatesInBrowser: generatesInBrowserSchema,
    confirmation: confirmationSchema.optional(),
  }),
]);
const nextSchema = z.union([
  locationSchema
    .extend({
      sessionId: z.number().int().positive(),
      problemFormat: z.literal('regular'),
      learningMode: learningModeSchema,
      tracesInBrowser: tracesInBrowserSchema,
    })
    .strict(),
  locationSchema.extend({
    sessionId: z.number().int().positive(),
    problemFormat: z.enum(['fillInBlank', 'bugFix']).optional(),
    learningMode: challengeModeSchema,
    generatesInBrowser: generatesInBrowserSchema,
    confirmation: confirmationSchema.optional(),
  }),
]);
const submissionSchema = locationSchema.extend({
  problemFormat: z.enum(['fillInBlank', 'bugFix']).optional(),
  learningMode: challengeModeSchema,
  sessionId: z.number().int().positive(),
  code: z.string().min(1).max(MAX_JAVA_PROGRAM_LENGTH),
  // Optional only to tell a page opened before the browser graded to reload: see `assertSentByCurrentPage`.
  status: z.enum(['correct', 'incorrect']).optional(),
});
type JavaSubmission = z.infer<typeof submissionSchema> & { status: 'correct' | 'incorrect' };
const regularSubmissionSchema = locationSchema
  .extend({
    sessionId: z.number().int().positive(),
    learningMode: learningModeSchema,
    requestId: z.string().min(1).max(200),
    context: z
      .object({ problemType: z.enum(['executionResult', 'step']), traceItemIndex: z.number().int().nonnegative() })
      .strict(),
    isCorrect: z.boolean(),
    /**
     * Whether the answered step is the last one of the trace, which only the browser generates. Optional only to tell
     * a page opened before the browser generated traces to reload: see `assertSentByCurrentPage`.
     */
    isLastStep: z.boolean().optional(),
  })
  .strict();
const switchSchema = locationSchema
  .extend({ sessionId: z.number().int().positive(), learningMode: learningModeSchema })
  .strict();
const endSchema = z.union([
  locationSchema
    .extend({
      sessionId: z.number().int().positive(),
      problemFormat: z.literal('regular'),
      learningMode: learningModeSchema,
    })
    .strict(),
  locationSchema
    .extend({
      sessionId: z.number().int().positive(),
      problemFormat: z.enum(['fillInBlank', 'bugFix']),
      learningMode: challengeModeSchema,
    })
    .strict(),
]);
// Outstanding generation offers expire when this server restarts. Persisted sessions need no ticket.
const ticketKey = randomBytes(32);
const queues = new Map<string, Promise<unknown>>();
const savingSubmissions = new Map<string, Promise<void>>();

export const exerciseProcedures = {
  startExercise: procedure
    .use(authorize)
    .input(startSchema)
    .mutation(async ({ ctx, input }) => {
      checkedLecture(input.courseId, input.lectureId);
      const format = input.problemFormat ?? 'fillInBlank';
      assertSentByCurrentPage(input.problemFormat === 'regular' ? input.tracesInBrowser : input.generatesInBrowser);
      const userId = ctx.session.superTokensUserId;
      return await lockedStart(`${userId}:${input.courseId}:${input.lectureId}:${input.learningMode}:${format}`, () =>
        startOrResume(
          { userId, courseId: input.courseId, lectureId: input.lectureId, format, mode: input.learningMode },
          input.problemFormat === 'regular' ? undefined : input.confirmation
        )
      );
    }),
  endExercise: procedure
    .use(authorize)
    .input(endSchema)
    .mutation(async ({ ctx, input }) => {
      checkedLecture(input.courseId, input.lectureId);
      const userId = ctx.session.superTokensUserId;
      const { learningMode, problemFormat } = input;
      ownedSession(input.sessionId, userId, input.courseId, input.lectureId, problemFormat, learningMode);
      return await lockedStart(`${userId}:${input.courseId}:${input.lectureId}:${learningMode}:${problemFormat}`, () =>
        enqueue(input.sessionId, () => {
          const session = ownedSession(
            input.sessionId,
            userId,
            input.courseId,
            input.lectureId,
            problemFormat,
            learningMode
          );
          if (session.completedAt === null) throw new TRPCError({ code: 'CONFLICT' });
          if (session.endedAt === null)
            db.update(exerciseSessions).set({ endedAt: new Date() }).where(eq(exerciseSessions.id, session.id)).run();
          return { status: 'ended' as const };
        })
      );
    }),
  nextExercise: procedure
    .use(authorize)
    .input(nextSchema)
    .mutation(async ({ ctx, input }) => {
      checkedLecture(input.courseId, input.lectureId);
      const format = input.problemFormat ?? 'fillInBlank';
      const userId = ctx.session.superTokensUserId;
      const mode = input.learningMode;
      return await lockedStart(`${userId}:${input.courseId}:${input.lectureId}:${mode}:${format}`, () => {
        const start = periodStart();
        const previous = ownedSession(input.sessionId, userId, input.courseId, input.lectureId, format, mode);
        assertSentByCurrentPage(input.problemFormat === 'regular' ? input.tracesInBrowser : input.generatesInBrowser);
        assertNotEnded(previous);
        if (!previous.completedAt) throw new TRPCError({ code: 'CONFLICT' });
        const newer = db
          .select()
          .from(exerciseSessions)
          .where(
            and(
              ...scopeConditions({ userId, courseId: input.courseId, lectureId: input.lectureId, mode, format }, start),
              gt(exerciseSessions.id, previous.id)
            )
          )
          .orderBy(asc(exerciseSessions.id))
          .all()
          .find(resumableProblem(input.courseId, input.lectureId, format, mode));
        return newer
          ? toDisplay(newer, format)
          : createFromCandidates(
              { userId, courseId: input.courseId, lectureId: input.lectureId, format, mode },
              previous,
              input.problemFormat === 'regular' ? undefined : input.confirmation
            );
      });
    }),
  submitExercise: procedure
    .use(authorize)
    .input(submissionSchema)
    .mutation(async ({ ctx, input }) => {
      const receivedAt = new Date();
      checkedLecture(input.courseId, input.lectureId);
      const userId = ctx.session.superTokensUserId;
      const format = input.problemFormat ?? 'fillInBlank';
      assertNotEnded(
        ownedSession(input.sessionId, userId, input.courseId, input.lectureId, format, 'challenge', receivedAt),
        receivedAt
      );
      // A request repeated while its first copy is being saved must not store the submission twice.
      const key = `${input.sessionId}:${input.status}:${input.code}`;
      const existing = savingSubmissions.get(key);
      if (existing) return await existing;
      const { status } = input;
      assertSentByCurrentPage(status);
      const saving = enqueue(input.sessionId, () =>
        saveJavaSubmission(userId, { ...input, status }, receivedAt, format)
      );
      savingSubmissions.set(key, saving);
      try {
        await saving;
      } finally {
        savingSubmissions.delete(key);
      }
    }),
  submitRegularExercise: procedure
    .use(authorize)
    .input(regularSubmissionSchema)
    .mutation(async ({ ctx, input }) => {
      checkedLecture(input.courseId, input.lectureId);
      const userId = ctx.session.superTokensUserId;
      assertNotEnded(
        ownedSession(input.sessionId, userId, input.courseId, input.lectureId, 'regular', input.learningMode)
      );
      const { isLastStep } = input;
      assertSentByCurrentPage(isLastStep);
      return await enqueue(input.sessionId, () => saveRegularVerdict(userId, { ...input, isLastStep }));
    }),
  switchRegularExerciseToStep: procedure
    .use(authorize)
    .input(switchSchema)
    .mutation(async ({ ctx, input }) => {
      checkedLecture(input.courseId, input.lectureId);
      const userId = ctx.session.superTokensUserId;
      return await enqueue(input.sessionId, () =>
        db.transaction((tx) => {
          const session = ownedSession(
            input.sessionId,
            userId,
            input.courseId,
            input.lectureId,
            'regular',
            input.learningMode
          );
          assertNotEnded(session);
          if (session.completedAt) throw new TRPCError({ code: 'CONFLICT' });
          if (session.problemType === 'step' && session.traceItemIndex === 1) return toRegularState(session);
          if (session.problemType !== 'executionResult' || session.traceItemIndex !== 0)
            throw new TRPCError({ code: 'CONFLICT' });
          const updated = tx
            .update(exerciseSessions)
            .set({ problemType: 'step', traceItemIndex: 1 })
            .where(eq(exerciseSessions.id, session.id))
            .returning()
            .get();
          if (!updated) throw new TRPCError({ code: 'CONFLICT' });
          return toRegularState(updated);
        })
      );
    }),
};

/**
 * A page opened before a deployment added `reported` to its request cannot report it. CONFLICT makes such a page
 * show its reload notice, whereas the BAD_REQUEST of input validation would look like a network failure to retry.
 */
function assertSentByCurrentPage<T>(reported: T | undefined): asserts reported is T {
  if (reported === undefined) throw new TRPCError({ code: 'CONFLICT', message: 'Reload the page to submit' });
}
const enqueue = async <T>(sessionId: number, action: () => T | Promise<T>): Promise<T> =>
  await serialize(`session:${sessionId}`, action);
const lockedStart = async <T>(key: string, action: () => T | Promise<T>): Promise<T> =>
  await serialize(`start:${key}`, action);
const serialize = async <T>(key: string, action: () => T | Promise<T>): Promise<T> => {
  const pending = (queues.get(key) ?? Promise.resolve()).then(action);
  const queued = pending.then(
    () => false,
    () => false
  );
  queues.set(key, queued);
  try {
    return await pending;
  } finally {
    if (queues.get(key) === queued) queues.delete(key);
  }
};
const checkedLecture = (courseId: string, lectureId: string): number => {
  const lectureIndex = findPythonLecture(courseId, lectureId)?.index ?? javaLectureIndex(courseId, lectureId);
  if (lectureIndex === undefined) throw new TRPCError({ code: 'NOT_FOUND' });
  return lectureIndex;
};
const javaLectureIndex = (courseId: string, lectureId: string): number | undefined => {
  const lectureIndex = Object.hasOwn(courseIdToLectureIds, courseId)
    ? courseIdToLectureIds[courseId as CourseId].indexOf(lectureId)
    : -1;
  return lectureIndex === -1 ? undefined : lectureIndex;
};
const findPythonLecture = (courseId: string, lectureId: string): PublicLecture | undefined => {
  const pythonCourseId = courseIdOfPythonSession(courseId);
  return pythonCourseId === undefined ? undefined : findPublicLecture(pythonCourseId, lectureId)?.lecture;
};
const periodStart = (at = new Date()): Date | undefined => getLearningPeriodFilter(at).createdAt?.gte;
const validateRegularState = (session: ExerciseSession): void => {
  if (
    !(
      (session.problemType === 'executionResult' && session.traceItemIndex === 0) ||
      (session.problemType === 'step' && session.traceItemIndex >= 1)
    )
  )
    throw new TRPCError({ code: 'CONFLICT' });
};
// code-gauge-allow functionParameterCount -- Each parameter is part of the session identity checked on every call.
const ownedSession = (
  id: number,
  userId: string,
  courseId: string,
  lectureId: string,
  format: ProblemFormat,
  mode: LearningMode,
  at = new Date()
): ExerciseSession => {
  const session = db.select().from(exerciseSessions).where(eq(exerciseSessions.id, id)).get();
  const start = periodStart(at);
  if (!session || (start && session.createdAt < start)) throw new TRPCError({ code: 'NOT_FOUND' });
  if (
    session.userId !== userId ||
    session.courseId !== courseId ||
    session.lectureId !== lectureId ||
    session.learningMode !== mode ||
    session.problemFormat !== format
  )
    throw new TRPCError({ code: 'UNAUTHORIZED' });
  // CONFLICT makes an open page reload, and Start then replaces the session with a current problem.
  if (mode === 'practice' && !getPracticeProblemIds(courseId, lectureId).includes(session.problemId))
    throw new TRPCError({ code: 'CONFLICT', message: 'Session problem is outside its practice bank' });
  if (format === 'regular') {
    validateRegularState(session);
    // Fails closed when the stored problem does not belong to the session's mode, e.g. a practice ID in a challenge.
    regularProgramTemplate(session.problemId, mode);
  }
  return session;
};
const candidatesFor = (courseId: string, lectureId: string, format: ProblemFormat, mode: LearningMode): string[] => {
  if (mode === 'practice') return getPracticeProblemIds(courseId, lectureId);
  const pythonLecture = findPythonLecture(courseId, lectureId);
  if (pythonLecture) return pythonLecture.challengeProblems.map(({ id }) => id);
  const lectureIndex = courseIdToLectureIds[courseId as CourseId].indexOf(lectureId);
  if (format === 'regular' && (courseId === 'tuBeginner1' || courseId === 'tuBeginner2'))
    return challengeBases
      .filter((base) => base.courseId === courseId && base.lectureIndex === lectureIndex)
      .map((base) => base.id);
  const configured = (
    format === 'regular' ? courseIdToLectureIndexToProblemIds : courseIdToLectureIndexToExerciseProblemIds
  )[courseId as CourseId]?.[lectureIndex];
  if (!configured) throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Missing challenge configuration' });
  for (const id of configured)
    if (!getProblemProgram(id) && !challengeBases.some((base) => base.id === id))
      throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: `Unknown challenge source: ${id}` });
  return configured;
};
const resumableProblem = (
  courseId: string,
  lectureId: string,
  format: ProblemFormat,
  mode: LearningMode
): ((row: ExerciseSession) => boolean) => {
  if (format !== 'regular') return (row) => row.generatedProblem !== null;
  // Regular exercise banks resume only their current problems, except for the checking course.
  if (courseId === 'test' && mode === 'challenge') return () => true;
  const candidates = new Set(candidatesFor(courseId, lectureId, format, mode));
  return (row) => candidates.has(row.problemId);
};
interface SessionScope {
  userId: string;
  courseId: string;
  lectureId: string;
  mode: string;
  format: string;
}
type ChallengeScope = SessionScope & { mode: LearningMode; format: ProblemFormat };
type DisplayResult = ExerciseDisplay | RegularExerciseDisplay | GenerationOffer | { status: 'noProblems' };
const startOrResume = (scope: ChallengeScope, confirmation?: Confirmation): DisplayResult => {
  const { courseId, lectureId, format, mode } = scope;
  const start = periodStart();
  const rows = db
    .select()
    .from(exerciseSessions)
    .where(and(...scopeConditions(scope, start)))
    .orderBy(desc(exerciseSessions.id))
    .all();
  const endedIndex = rows.findIndex((row) => row.endedAt !== null);
  const resumable = endedIndex === -1 ? rows : rows.slice(0, endedIndex);
  const eligible = resumable.filter(resumableProblem(courseId, lectureId, format, mode));
  const selected = eligible.find((row) => row.completedAt === null) ?? eligible[0];
  return selected ? toDisplay(selected, format) : createFromCandidates(scope, rows[0], confirmation);
};
const createFromCandidates = (
  scope: ChallengeScope,
  previous: ExerciseSession | undefined,
  confirmation?: Confirmation
): DisplayResult => {
  const { userId, courseId, lectureId, format, mode } = scope;
  const predecessor = previous?.id ?? 0;
  const configured = candidatesFor(courseId, lectureId, format, mode);
  if (configured.length === 0) return { status: 'noProblems' as const };
  const candidates = configured.length > 1 ? configured.filter((id) => id !== previous?.problemId) : configured;
  const seed = confirmation?.seed ?? randomUUID();
  const ticket = createHmac('sha256', ticketKey)
    .update(JSON.stringify([userId, courseId, lectureId, format, predecessor, periodStart()?.getTime(), seed]))
    .digest('hex');
  if (format !== 'regular' && !confirmation) {
    return {
      status: 'generate',
      candidates,
      seed,
      ticket,
      predecessor,
      courseId,
      lectureIndex: checkedLecture(courseId, lectureId),
      format,
    };
  }
  if (
    confirmation &&
    (confirmation.ticket !== ticket ||
      confirmation.predecessor !== predecessor ||
      !candidates.includes(confirmation.problemId))
  )
    throw new TRPCError({ code: 'CONFLICT' });
  const problemId = confirmation?.problemId ?? candidates[Math.floor(Math.random() * candidates.length)];
  // Look up before inserting: a session whose problem does not exist would be resumed and fail forever.
  if (format === 'regular') regularProgramTemplate(problemId, mode);

  const row = db
    .insert(exerciseSessions)
    .values({
      userId,
      courseId,
      lectureId,
      learningMode: mode,
      problemFormat: format,
      problemId,
      generatedProblem: confirmation && JSON.stringify(confirmation.snapshot),
      seed,
      problemType: format === 'regular' ? 'executionResult' : format,
      traceItemIndex: 0,
    })
    .returning()
    .get();
  return toDisplay(row, format);
};
const regularProgramTemplate = (problemId: string, mode: LearningMode): string => {
  const template =
    mode === 'practice'
      ? Object.hasOwn(practiceIdToDefinition, problemId)
        ? practiceIdToDefinition[problemId].program
        : undefined
      : (challengeBases.find(({ id }) => id === problemId)?.java ??
        pythonChallengeBases.find(({ id }) => id === problemId)?.python ??
        getProblemProgram(problemId));
  if (!template || extractBlanks(template).answers.length > 0)
    throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: `Invalid regular problem: ${problemId}` });
  return template;
};
const savedChallenge = (session: ExerciseSession): JavaProblemPresentation => {
  if (!session.generatedProblem)
    throw new TRPCError({ code: 'CONFLICT', message: 'This exercise has been retired. Start a new exercise.' });
  const { displayProgram, finalBoard, finalTurtles } = generatedProblemSchema.parse(
    JSON.parse(session.generatedProblem)
  );
  return { displayProgram, finalBoard, finalTurtles };
};
const toRegularState = (row: ExerciseSession): RegularExerciseState => ({
  problemFormat: 'regular',
  sessionId: row.id,
  problemId: row.problemId,
  seed: row.seed,
  problemType: row.problemType as RegularExerciseState['problemType'],
  traceItemIndex: row.traceItemIndex,
  completed: Boolean(row.completedAt),
});
const toDisplay = (row: ExerciseSession, format: ProblemFormat): ExerciseDisplay | RegularExerciseDisplay => {
  if (format === 'regular') {
    validateRegularState(row);
    return {
      ...toRegularState(row),
      programTemplate: regularProgramTemplate(row.problemId, row.learningMode as LearningMode),
    };
  }
  return {
    problemFormat: format,
    sessionId: row.id,
    problemId: row.problemId,
    ...savedChallenge(row),
    completed: Boolean(row.completedAt),
  };
};
// code-gauge-allow functionCognitiveComplexity -- The function predates this change, which only renames the value it returns.
const saveRegularVerdict = (
  userId: string,
  input: z.infer<typeof regularSubmissionSchema> & { isLastStep: boolean }
): RegularExerciseState =>
  db.transaction((tx) => {
    const current = ownedSession(
      input.sessionId,
      userId,
      input.courseId,
      input.lectureId,
      'regular',
      input.learningMode
    );
    assertNotEnded(current);
    const previous = tx
      .select()
      .from(exerciseSubmissions)
      .where(
        and(eq(exerciseSubmissions.sessionId, input.sessionId), eq(exerciseSubmissions.requestId, input.requestId))
      )
      .get();
    const status = input.isCorrect ? 'correct' : 'incorrect';
    if (previous) {
      if (
        previous.problemType !== input.context.problemType ||
        previous.traceItemIndex !== input.context.traceItemIndex ||
        previous.status !== status
      )
        throw new TRPCError({ code: 'CONFLICT' });
      return toRegularState(current);
    }
    if (
      current.completedAt ||
      current.problemType !== input.context.problemType ||
      current.traceItemIndex !== input.context.traceItemIndex
    )
      throw new TRPCError({ code: 'CONFLICT' });
    tx.insert(exerciseSubmissions)
      .values({
        sessionId: current.id,
        status,
        problemType: current.problemType,
        traceItemIndex: current.traceItemIndex,
        requestId: input.requestId,
      })
      .run();
    if (!input.isCorrect) return toRegularState(current);
    const completed = current.problemType === 'executionResult' || input.isLastStep;
    const updated = tx
      .update(exerciseSessions)
      .set(completed ? { completedAt: new Date() } : { traceItemIndex: current.traceItemIndex + 1 })
      .where(eq(exerciseSessions.id, current.id))
      .returning()
      .get();
    if (!updated) throw new TRPCError({ code: 'CONFLICT' });
    return toRegularState(updated);
  });
const saveJavaSubmission = (
  userId: string,
  { sessionId, courseId, lectureId, code, status }: JavaSubmission,
  receivedAt: Date,
  format: JavaChallengeFormat
): void => {
  const session = ownedSession(sessionId, userId, courseId, lectureId, format, 'challenge', receivedAt);
  assertNotEnded(session, receivedAt);
  savedChallenge(session);
  db.transaction((tx) => {
    const current = tx.select().from(exerciseSessions).where(eq(exerciseSessions.id, sessionId)).get();
    if (!current) throw new TRPCError({ code: 'NOT_FOUND' });
    assertNotEnded(current, receivedAt);
    if (current.completedAt) return;
    tx.insert(exerciseSubmissions)
      .values({ createdAt: receivedAt, sessionId, code, status, gradingStage: GRADING_STAGE })
      .run();
    if (status === 'correct')
      tx.update(exerciseSessions).set({ completedAt: receivedAt }).where(eq(exerciseSessions.id, sessionId)).run();
  });
};

const assertNotEnded = (session: ExerciseSession, at = new Date()): void => {
  const start = periodStart(at);
  const ended = db
    .select({ id: exerciseSessions.id })
    .from(exerciseSessions)
    .where(
      and(
        ...scopeConditions(
          {
            userId: session.userId,
            courseId: session.courseId,
            lectureId: session.lectureId,
            mode: session.learningMode,
            format: session.problemFormat,
          },
          start
        ),
        gte(exerciseSessions.id, session.id),
        isNotNull(exerciseSessions.endedAt)
      )
    )
    .get();
  if (ended) throw new TRPCError({ code: 'CONFLICT' });
};
const scopeConditions = (scope: SessionScope, start: Date | undefined): (SQL | undefined)[] => [
  eq(exerciseSessions.userId, scope.userId),
  eq(exerciseSessions.courseId, scope.courseId),
  eq(exerciseSessions.lectureId, scope.lectureId),
  eq(exerciseSessions.learningMode, scope.mode),
  eq(exerciseSessions.problemFormat, scope.format),
  start ? gte(exerciseSessions.createdAt, start) : undefined,
];
