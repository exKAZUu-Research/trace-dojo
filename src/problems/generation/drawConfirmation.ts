import { Random } from '../../app/utils/random';
import type { Confirmation, GenerationOffer } from './offer';
import { snapshotOf } from './snapshot';

/** Confirms the first of the offer's shuffled candidates that yields an exercise, or nothing when none does. */
export function drawConfirmation(
  offer: GenerationOffer,
  instantiate: (problemId: string) => Parameters<typeof snapshotOf>[0] | undefined
): Confirmation | undefined {
  const { seed, ticket, predecessor } = offer;
  // Each draw restarts its own Random, so sharing `seed` would tie the chosen source to the range drawn from it.
  for (const problemId of new Random(`${seed}:source`).shuffle([...offer.candidates])) {
    const problem = instantiate(problemId);
    if (problem) return { ticket, predecessor, problemId, seed, snapshot: snapshotOf(problem) };
  }
  return;
}
