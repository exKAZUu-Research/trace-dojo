import { runGenerationWorker } from '../../generateInBrowser';
import type { Confirmation, GenerationOffer } from '../../offer';

export function generatePythonInBrowser(offer: GenerationOffer): Promise<Confirmation | undefined> {
  return runGenerationWorker(
    offer,
    'confirmation',
    () => new Worker(new URL('generationWorker.ts', import.meta.url), { type: 'module' })
  );
}
