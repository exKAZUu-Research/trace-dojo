import { generateConfirmation } from '../../src/problems/generation/confirm';
import { type Confirmation, type GenerationOffer, requestExercise } from '../../src/problems/generation/offer';

export async function finishGeneration<I extends object, T extends object>(
  invoke: (input: I) => Promise<T>,
  input: I
): Promise<Exclude<T, GenerationOffer> | { status: 'noProblems' }> {
  return await requestExercise(
    (confirmation?: Confirmation) => invoke(confirmation ? { ...input, confirmation } : input),
    (offer: GenerationOffer) => Promise.resolve(generateConfirmation(offer))
  );
}
