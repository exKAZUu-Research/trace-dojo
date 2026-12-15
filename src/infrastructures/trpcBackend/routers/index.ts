import { TRPCError } from '@trpc/server';
import { and, eq, gte, sql } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { getLearningPeriodFilter } from '@/learningPeriod';
import { pythonOrdinaryPrograms } from '@/problems/catalog/python/regular';
import { getProblemProgram } from '@/problems/problemData';
import { isTraceProblemType } from '@/types';

import { problemSessions, problemSubmissions } from '../../../../db/schema';
import { db } from '../../database';
import { authorize } from '../middlewares';
import { procedure, router } from '../trpc';
import { exerciseProcedures } from './exercises';

export const backendRouter = router({
  ...exerciseProcedures,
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
    .mutation(async ({ ctx, input: { id, incrementalElapsedMilliseconds, ...data } }) => {
      if (data.problemType === 'step' && data.traceItemIndex === 0) {
        throw new TRPCError({ code: 'BAD_REQUEST' });
      }

      const ownedSession = await db.query.problemSessions.findFirst({
        where: { id, userId: ctx.session.superTokensUserId, ...getLearningPeriodFilter() },
      });
      if (!ownedSession) throw new TRPCError({ code: 'NOT_FOUND' });
      if (!isRegularProblem(ownedSession.problemId) || !isTraceProblemType(ownedSession.problemType))
        throw new TRPCError({ code: 'BAD_REQUEST' });
      const start = getLearningPeriodFilter().createdAt?.gte;
      const problemSession = db
        .update(problemSessions)
        .set({
          ...data,
          updatedAt: new Date(),
          elapsedMilliseconds: incrementalElapsedMilliseconds
            ? sql`${problemSessions.elapsedMilliseconds} + ${incrementalElapsedMilliseconds}`
            : undefined,
        })
        .where(
          and(
            eq(problemSessions.id, id),
            eq(problemSessions.userId, ctx.session.superTokensUserId),
            start ? gte(problemSessions.createdAt, start) : undefined
          )
        )
        .returning()
        .get();
      if (!problemSession) throw new TRPCError({ code: 'NOT_FOUND' });
      revalidateLecturePages();
      return problemSession;
    }),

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
    .mutation(async ({ ctx, input }) => {
      const receivedAt = new Date();
      db.transaction((tx) => {
        const session = tx.query.problemSessions
          .findFirst({
            where: { id: input.sessionId, ...getLearningPeriodFilter(receivedAt) },
          })
          .sync();
        if (!session) throw new TRPCError({ code: 'NOT_FOUND' });
        if (session.userId !== ctx.session.superTokensUserId) throw new TRPCError({ code: 'UNAUTHORIZED' });

        if (!isRegularProblem(session.problemId) || !isTraceProblemType(session.problemType))
          throw new TRPCError({ code: 'BAD_REQUEST' });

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
      });
      revalidateLecturePages();
    }),

  countIncorrectSubmissions: procedure
    .use(authorize)
    .input(
      z.object({
        sessionId: z.number().int().positive(),
      })
    )
    .query(async ({ ctx, input }) => {
      const submissions = await db.query.problemSubmissions.findMany({
        columns: { id: true },
        where: {
          sessionId: input.sessionId,
          session: { userId: ctx.session.superTokensUserId, ...getLearningPeriodFilter() },
          isCorrect: false,
        },
      });
      return submissions.length;
    }),
});

const isRegularProblem = (problemId: string): boolean =>
  getProblemProgram(problemId) !== undefined || Object.hasOwn(pythonOrdinaryPrograms, problemId);

const revalidateLecturePages = (): void => {
  revalidatePath('/courses/[courseId]/lectures/[lectureId]', 'page');
  revalidatePath('/public-problems/python/[courseId]/lectures/[lectureId]', 'page');
};

export type BackendRouter = typeof backendRouter;
