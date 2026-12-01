import { z } from 'zod';

import { generatedProblemSchema } from './snapshot';
import type { ChallengeFormat } from './types';

export interface GenerationOffer {
  status: 'generate';
  candidates: string[];
  seed: string;
  predecessor: number;
  ticket: string;
  courseId: string;
  lectureIndex: number;
  format: ChallengeFormat;
}

export const confirmationSchema = z
  .object({
    predecessor: z.number().int().nonnegative(),
    seed: z.uuid(),
    ticket: z.string().length(64),
    problemId: z.string().max(200),
    snapshot: generatedProblemSchema,
  })
  .strict();
export type Confirmation = z.infer<typeof confirmationSchema>;

export async function requestExercise<T extends object>(
  request: (confirmation?: Confirmation) => Promise<T | GenerationOffer>,
  generate: (offer: GenerationOffer) => Promise<Confirmation | undefined>,
  isCurrent: () => boolean = () => true
): Promise<Exclude<T, GenerationOffer> | { status: 'noProblems' }> {
  const result = await request();
  if (!isOffer(result)) return result as Exclude<T, GenerationOffer>;
  if (!isCurrent()) throw new Error('Exercise request is no longer active');
  const confirmation = await generate(result);
  if (!isCurrent()) throw new Error('Exercise request is no longer active');
  if (!confirmation) return { status: 'noProblems' };
  const saved = await request(confirmation);
  if (isOffer(saved)) throw new Error('Challenge confirmation was not accepted');
  return saved as Exclude<T, GenerationOffer>;
}

function isOffer(result: object): result is GenerationOffer {
  return 'status' in result && result.status === 'generate';
}
