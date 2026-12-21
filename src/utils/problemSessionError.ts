import { z } from 'zod';

const staleProblemSessionErrorSchema = z.object({ data: z.object({ code: z.enum(['NOT_FOUND', 'CONFLICT']) }) });

export function isProblemSessionStale(error: unknown): boolean {
  return staleProblemSessionErrorSchema.safeParse(error).success;
}

const staleChallengeSessionErrorSchema = z.object({
  data: z.object({ code: z.enum(['CONFLICT', 'NOT_FOUND', 'UNAUTHORIZED']) }),
});

/** The server refuses these on the challenge session's state (advanced, completed, or expired), so the view must be reloaded. */
export function isChallengeSessionStale(error: unknown): boolean {
  return staleChallengeSessionErrorSchema.safeParse(error).success;
}
