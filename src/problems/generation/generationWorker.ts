import type { GenerationOffer } from './offer';

// Register before loading the grammar: the caller can post its offer while WASM is still initializing.
globalThis.addEventListener('message', (event: MessageEvent<GenerationOffer>) => {
  void generate(event.data);
});

async function generate(offer: GenerationOffer): Promise<void> {
  try {
    const { generateConfirmation } = await import('./confirm');
    globalThis.postMessage({ confirmation: generateConfirmation(offer) });
  } catch (error) {
    globalThis.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
}
