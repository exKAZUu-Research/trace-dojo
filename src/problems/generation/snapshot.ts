import { z } from 'zod';

import type { ChallengeTarget } from './types';

export const generatedProblemSchema = z
  .object({
    version: z.literal(1),
    displayProgram: z.string().min(1).max(20_000),
    finalBoard: z.string().regex(/^(?:[.#RBGYP]{7}\n){6}[.#RBGYP]{7}$/),
    finalTurtles: z
      .array(
        z.object({
          x: z.number().int(),
          y: z.number().int(),
          color: z.enum(['#', 'R', 'B', 'G', 'Y', 'P']),
          dir: z.enum(['N', 'E', 'S', 'W']),
        })
      )
      .max(20_000),
  })
  .strict();
export type GeneratedProblemSnapshot = z.infer<typeof generatedProblemSchema>;

/** Persist only the displayed program and judging target. Source/seed or policy edits must never change an admitted exercise. */
export function snapshotOf(problem: ChallengeTarget & { displayProgram: string }): GeneratedProblemSnapshot {
  return generatedProblemSchema.parse({
    version: 1,
    displayProgram: problem.displayProgram,
    finalBoard: problem.finalBoard,
    finalTurtles: problem.finalTurtles,
  });
}
