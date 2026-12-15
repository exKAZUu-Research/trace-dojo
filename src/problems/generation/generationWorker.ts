import type { GenerationOffer } from './offer';
import type { MainGenerationInput } from './types';

// Register before loading the grammar: the caller can post its request while WASM is still initializing.
globalThis.addEventListener('message', (event: MessageEvent<GenerationOffer | MainGenerationInput>) => {
  void generate(event.data);
});

async function generate(input: GenerationOffer | MainGenerationInput): Promise<void> {
  try {
    if ('kind' in input) {
      const { instantiateMainExercise } = await import('./instantiate');
      globalThis.postMessage({ snapshot: await instantiateMainExercise(input) });
    } else {
      const { generateConfirmation } = await import('./confirm');
      globalThis.postMessage({ confirmation: await generateConfirmation(input) });
    }
  } catch (error) {
    globalThis.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
}
