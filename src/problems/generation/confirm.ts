import { Random } from '../../app/utils/random';
import { instantiateGeneratedChallenge } from './instantiate';
import type { Confirmation, GenerationOffer } from './offer';
import { snapshotOf } from './snapshot';

export function generateConfirmation(offer: GenerationOffer): Confirmation | undefined {
  const { seed, format, courseId, lectureIndex, predecessor } = offer;
  for (const problemId of new Random(seed).shuffle([...offer.candidates])) {
    const problem = instantiateGeneratedChallenge(problemId, seed, format, courseId, lectureIndex);
    if (problem) return { ticket: offer.ticket, predecessor, problemId, seed, snapshot: snapshotOf(problem) };
  }
  return;
}
