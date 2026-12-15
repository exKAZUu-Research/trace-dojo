import { runGenerationWorker } from '../../generateInBrowser';
import type { Confirmation, GenerationOffer } from '../../offer';

export async function generatePythonInBrowser(offer: GenerationOffer): Promise<Confirmation | undefined> {
  return await runGenerationWorker(
    new Worker(new URL('generationWorker.ts', import.meta.url), { type: 'module' }),
    offer
  );
}
