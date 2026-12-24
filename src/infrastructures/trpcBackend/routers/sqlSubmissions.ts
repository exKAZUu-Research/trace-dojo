import { TRPCError } from '@trpc/server';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';

import { numberedProblems } from '@/problems/sql/problemSet';
import { sqlProblemSets } from '@/problems/sql/problemSets';
import { solvesProblem, sqlSubmissionSchema } from '@/problems/sql/submission';

import { sqlSubmissions } from '../../../../db/schema';
import { db } from '../../database';
import { authorize } from '../middlewares';
import { procedure } from '../trpc';

const PROBLEM_IDS_BY_SET: ReadonlyMap<string, ReadonlySet<string>> = new Map(
  sqlProblemSets.map((problemSet) => [
    problemSet.id,
    new Set(numberedProblems(problemSet).map(({ problem }) => problem.id)),
  ])
);

const problemSetIdSchema = z.string().refine((id) => PROBLEM_IDS_BY_SET.has(id));

export const sqlSubmissionProcedures = {
  submitSqlProblem: procedure
    .use(authorize)
    .input(z.object({ problemSetId: problemSetIdSchema, problemId: z.string(), submission: sqlSubmissionSchema }))
    .mutation(({ ctx, input: { problemSetId, problemId, submission } }) => {
      if (!PROBLEM_IDS_BY_SET.get(problemSetId)?.has(problemId)) throw new TRPCError({ code: 'BAD_REQUEST' });
      const step = submission.mode === 'step' ? submission : undefined;
      db.insert(sqlSubmissions)
        .values({
          userId: ctx.session.superTokensUserId,
          problemSetId,
          problemId,
          mode: submission.mode,
          stepIndex: step?.stepIndex,
          stepClause: step?.stepClause,
          answer: submission.answer,
          verdict: submission.verdict,
          solvesProblem: solvesProblem(submission),
        })
        .run();
    }),

  solvedSqlProblemIds: procedure
    .use(authorize)
    .input(z.object({ problemSetId: problemSetIdSchema }))
    .output(z.array(z.string()))
    .query(({ ctx, input: { problemSetId } }) =>
      db
        .selectDistinct({ problemId: sqlSubmissions.problemId })
        .from(sqlSubmissions)
        .where(
          and(
            eq(sqlSubmissions.userId, ctx.session.superTokensUserId),
            eq(sqlSubmissions.problemSetId, problemSetId),
            eq(sqlSubmissions.solvesProblem, true)
          )
        )
        .all()
        .map(({ problemId }) => problemId)
    ),
};
