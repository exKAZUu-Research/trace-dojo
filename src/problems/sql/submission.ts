import { z } from 'zod';

/** The longest SQL that a submission records, far beyond any answer of the problem sets. */
export const MAX_SQL_SUBMISSION_LENGTH = 10_000;

/** A submission to a problem of an SQL problem set, as the browser that graded it reports it. */
export const sqlSubmissionSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('answer'),
    answer: z.string().max(MAX_SQL_SUBMISSION_LENGTH),
    verdict: z.enum(['correct', 'incorrect', 'incorrectOnHidden']),
  }),
  z.object({
    mode: z.literal('step'),
    stepIndex: z.number().int().nonnegative(),
    stepClause: z.string().min(1).max(100),
    /** Absent for a step of a problem that shows the SQL, whose learners make a table rather than SQL. */
    answer: z.string().max(MAX_SQL_SUBMISSION_LENGTH).optional(),
    verdict: z.enum(['correct', 'incorrect', 'incorrectOnHidden']),
    /** Whether the step is the last one, whose correct submission solves the problem. */
    last: z.boolean(),
  }),
]);
export type SqlSubmission = z.infer<typeof sqlSubmissionSchema>;

/** Cuts SQL longer than a submission records, so that the submission is recorded all the same. */
export function clipAnswer(submission: SqlSubmission): SqlSubmission {
  const { answer } = submission;
  if (answer === undefined || answer.length <= MAX_SQL_SUBMISSION_LENGTH) return submission;
  return { ...submission, answer: answer.slice(0, MAX_SQL_SUBMISSION_LENGTH) };
}

export function solvesProblem(submission: SqlSubmission): boolean {
  return submission.verdict === 'correct' && (submission.mode === 'answer' || submission.last);
}
