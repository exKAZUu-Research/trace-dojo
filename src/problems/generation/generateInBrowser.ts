import type { Confirmation, GenerationOffer } from './offer';

export async function generateInBrowser(
  offer: GenerationOffer,
  createWorker = () => new Worker(new URL('../generation/generationWorker.ts', import.meta.url), { type: 'module' })
): Promise<Confirmation | undefined> {
  const worker = createWorker();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise((resolve, reject) => {
      timeout = setTimeout(() => reject(new Error('Challenge generation timed out')), 60_000);
      worker.addEventListener(
        'message',
        ({ data }: MessageEvent<{ confirmation: Confirmation | undefined } | { error: string }>) => {
          if ('error' in data) reject(new Error(data.error));
          else resolve(data.confirmation);
        }
      );
      worker.addEventListener('error', (event) => reject(new Error(event.message)));
      worker.postMessage(offer);
    });
  } finally {
    clearTimeout(timeout);
    worker.terminate();
  }
}
