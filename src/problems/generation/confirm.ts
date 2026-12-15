import { drawConfirmation } from './drawConfirmation';
import { instantiateGeneratedChallenge } from './instantiate';
import type { Confirmation, GenerationOffer } from './offer';

export function generateConfirmation(offer: GenerationOffer): Confirmation | undefined {
  const { seed, format, courseId, lectureIndex } = offer;
  return drawConfirmation(offer, (problemId) =>
    instantiateGeneratedChallenge(problemId, seed, format, courseId, lectureIndex)
  );
}
