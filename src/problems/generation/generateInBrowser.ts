import type { Confirmation, GenerationOffer } from './offer';

export async function generateInBrowser(
  offer: GenerationOffer,
  createWorker = () => new Worker(new URL('../generation/generationWorker.ts', import.meta.url), { type: 'module' })
): Promise<Confirmation | undefined> {
  return await runGenerationWorker(createWorker(), offer);
}

/** Posts a request to a generation worker, which answers with `{ result }` or `{ error }`, and stops the worker after. */
export async function runGenerationWorker<T>(worker: Worker, request: unknown): Promise<T> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise((resolve, reject) => {
      timeout = setTimeout(() => reject(new Error('Challenge generation timed out')), 60_000);
      worker.addEventListener('message', ({ data }: MessageEvent<{ result: T } | { error: string }>) => {
        if ('error' in data) reject(new Error(data.error));
        else resolve(data.result);
      });
      worker.addEventListener('error', (event) => reject(new Error(event.message)));
      worker.postMessage(request);
    });
  } finally {
    clearTimeout(timeout);
    worker.terminate();
  }
}
