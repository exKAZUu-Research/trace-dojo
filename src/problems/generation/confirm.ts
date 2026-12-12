import { Random } from '../../app/utils/random';
import { instantiateGeneratedChallenge } from './instantiate';
import type { Confirmation, GenerationOffer } from './offer';
import { snapshotOf } from './snapshot';

export async function generateConfirmation(offer: GenerationOffer): Promise<Confirmation | undefined> {
  const { seed, format, courseId, lectureIndex, predecessor } = offer;
  // Each draw restarts its own Random, so sharing `seed` would tie the chosen source to the range drawn from it.
  for (const problemId of new Random(`${seed}:source`).shuffle([...offer.candidates])) {
    const problem = await instantiateGeneratedChallenge(problemId, seed, format, courseId, lectureIndex);
    if (problem) return { ticket: offer.ticket, predecessor, problemId, seed, snapshot: snapshotOf(problem) };
  }
  return;
}
