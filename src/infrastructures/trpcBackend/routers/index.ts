import { TRPCError } from '@trpc/server';
import { and, eq, sql } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { isInLearningPeriod } from '@/learningPeriod';
import { GRADING_STAGE } from '@/problems/fillInBlank/gradingStage';
import { MAX_JAVA_PROGRAM_LENGTH } from '@/problems/fillInBlank/javaProgram';
import { generatedProblemSchema } from '@/problems/generation/snapshot';

import { problemSessions, problemSubmissions } from '../../../../db/schema';
import { db } from '../../database';
import { authorize } from '../middlewares';
import { procedure, router } from '../trpc';
import { exerciseProcedures } from './exercises';
import {
  checkGeneratedIdentity,
  ownedOrdinarySession,
  sessionEntry,
  storedSnapshot,
  validMode,
} from './ordinarySessions';
import { sqlSubmissionProcedures } from './sqlSubmissions';

const generatedIdentity = z.object({ problemId: z.string().min(1), problemFormat: z.enum(['fillInBlank', 'bugFix']) });

export const backendRouter = router({
  ...exerciseProcedures,
  ...sqlSubmissionProcedures,
  getSession: procedure
    .use(authorize)
    .output(z.object({ userId: z.string() }))
    .query(({ ctx }) => ({ userId: ctx.session.superTokensUserId })),

  updateProblemSession: procedure
    .use(authorize)
    .input(
      z.object({
        id: z.number().int().positive(),
        problemType: z.string().min(1).optional(),
        traceItemIndex: z.number().int().nonnegative().optional(),
        incrementalElapsedMilliseconds: z.number().nonnegative().optional(),
      })
    )
    .mutation(({ ctx, input: { id, incrementalElapsedMilliseconds, ...data } }) => {
      const now = new Date();
      const updated = db.transaction((tx) => {
        const session = ownedOrdinarySession(tx, id, ctx.session.superTokensUserId, now);
        const entry = sessionEntry(session);
        if (session.completedAt) {
          if (data.problemType !== undefined || data.traceItemIndex !== undefined)
            throw new TRPCError({ code: 'CONFLICT' });
          return session;
        }
        const type = data.problemType ?? session.problemType;
        const index = data.traceItemIndex ?? session.traceItemIndex;
        if (type === 'step' && index === 0) throw new TRPCError({ code: 'BAD_REQUEST' });
        if (!validMode(entry.format, type) || (type !== 'step' && index !== 0))
          throw new TRPCError({ code: 'BAD_REQUEST' });
        return tx
          .update(problemSessions)
          .set({
            ...data,
            updatedAt: now,
            elapsedMilliseconds: incrementalElapsedMilliseconds
              ? sql`${problemSessions.elapsedMilliseconds} + ${incrementalElapsedMilliseconds}`
              : undefined,
          })
          .where(eq(problemSessions.id, id))
          .returning()
          .get()!;
      });
      revalidatePath('/courses/[courseId]/lectures/[lectureId]', 'page');
      return updated;
    }),

  admitGeneratedProblem: procedure
    .use(authorize)
    .input(generatedIdentity.extend({ sessionId: z.number().int().positive(), snapshot: generatedProblemSchema }))
    .mutation(({ ctx, input }) =>
      db.transaction((tx) => {
        const session = ownedOrdinarySession(tx, input.sessionId, ctx.session.superTokensUserId, new Date());
        checkGeneratedIdentity(session, sessionEntry(session).format, input);
        if (session.generatedProblem !== null) return storedSnapshot(session);
        tx.update(problemSessions)
          .set({ generatedProblem: JSON.stringify(input.snapshot) })
          .where(eq(problemSessions.id, session.id))
          .run();
        return input.snapshot;
      })
    ),

  createProblemSubmission: procedure
    .use(authorize)
    .input(
      z.object({
        sessionId: z.number().int().positive(),
        problemType: z.string(),
        traceItemIndex: z.number().int().nonnegative(),
        isCorrect: z.boolean(),
        incrementalElapsedMilliseconds: z.number().nonnegative(),
        isCompleted: z.boolean(),
      })
    )
    .mutation(({ ctx, input }) => {
      const receivedAt = new Date();
      const hadEarlierMistake = db.transaction((tx) => {
        const session = ownedOrdinarySession(tx, input.sessionId, ctx.session.superTokensUserId, receivedAt);
        const entry = sessionEntry(session);
        if (entry.format !== 'regular') throw new TRPCError({ code: 'BAD_REQUEST' });
        if (
          session.completedAt ||
          input.problemType !== session.problemType ||
          input.traceItemIndex !== session.traceItemIndex
        )
          throw new TRPCError({ code: 'CONFLICT' });

        const mistake = tx
          .select({ id: problemSubmissions.id })
          .from(problemSubmissions)
          .where(and(eq(problemSubmissions.sessionId, session.id), eq(problemSubmissions.isCorrect, false)))
          .get();
        const updatedSession = tx
          .update(problemSessions)
          .set({
            updatedAt: receivedAt,
            elapsedMilliseconds: sql`${problemSessions.elapsedMilliseconds} + ${input.incrementalElapsedMilliseconds}`,
            completedAt: input.isCompleted ? receivedAt : undefined,
          })
          .where(eq(problemSessions.id, session.id))
          .returning()
          .get()!;
        tx.insert(problemSubmissions)
          .values({
            sessionId: session.id,
            problemType: input.problemType,
            traceItemIndex: input.traceItemIndex,
            isCorrect: input.isCorrect,
            elapsedMilliseconds: updatedSession.elapsedMilliseconds,
          })
          .run();
        return mistake !== undefined;
      });
      revalidatePath('/courses/[courseId]/lectures/[lectureId]', 'page');
      return { hadEarlierMistake };
    }),

  createFillInBlankSubmission: procedure
    .use(authorize)
    .input(
      generatedIdentity.extend({
        sessionId: z.number().int().positive(),
        code: z.string().min(1).max(MAX_JAVA_PROGRAM_LENGTH),
        elapsedMilliseconds: z.number().nonnegative(),
        isCorrect: z.boolean(),
      })
    )
    .mutation(({ ctx, input }) => {
      const receivedAt = new Date();
      db.transaction((tx) => {
        const session = ownedOrdinarySession(tx, input.sessionId, ctx.session.superTokensUserId, receivedAt);
        const entry = sessionEntry(session);
        checkGeneratedIdentity(session, entry.format, input);
        storedSnapshot(session);
        if (session.completedAt) throw new TRPCError({ code: 'CONFLICT' });
        tx.insert(problemSubmissions)
          .values({
            sessionId: session.id,
            problemType: session.problemType,
            traceItemIndex: session.traceItemIndex,
            elapsedMilliseconds: input.elapsedMilliseconds,
            isCorrect: input.isCorrect,
            code: input.code,
            gradingStage: GRADING_STAGE,
          })
          .run();
        if (input.isCorrect) {
          tx.update(problemSessions).set({ completedAt: receivedAt }).where(eq(problemSessions.id, session.id)).run();
        }
      });
      if (input.isCorrect) revalidatePath('/courses/[courseId]/lectures/[lectureId]', 'page');
    }),

  countIncorrectSubmissions: procedure
    .use(authorize)
    .input(
      z.object({
        sessionId: z.number().int().positive(),
      })
    )
    .query(async ({ ctx, input }) => {
      const session = await db.query.problemSessions.findFirst({
        columns: { courseId: true, createdAt: true },
        where: { id: input.sessionId, userId: ctx.session.superTokensUserId },
        with: { submissions: { columns: { id: true }, where: { isCorrect: false } } },
      });
      return session && isInLearningPeriod(session) ? session.submissions.length : 0;
    }),
});

export type BackendRouter = typeof backendRouter;
