import type { Confirmation, GenerationOffer } from './offer';
import type { GeneratedProblemSnapshot } from './snapshot';
import type { MainGenerationInput } from './types';

interface WorkerResults {
  confirmation: Confirmation | undefined;
  snapshot: GeneratedProblemSnapshot | undefined;
}

export function generateInBrowser(
  offer: GenerationOffer,
  createWorker = generationWorker
): Promise<Confirmation | undefined> {
  return generate(offer, 'confirmation', createWorker);
}

export function generateMainInBrowser(
  input: MainGenerationInput,
  createWorker = generationWorker
): Promise<GeneratedProblemSnapshot | undefined> {
  return generate(input, 'snapshot', createWorker);
}

async function generate<K extends keyof WorkerResults>(
  input: GenerationOffer | MainGenerationInput,
  field: K,
  createWorker: () => Worker
): Promise<WorkerResults[K]> {
  const worker = createWorker();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise((resolve, reject) => {
      timeout = setTimeout(() => reject(new Error('Exercise generation timed out')), 60_000);
      worker.addEventListener('message', ({ data }: MessageEvent<Pick<WorkerResults, K> | { error: string }>) => {
        if ('error' in data) reject(new Error(data.error));
        else resolve(data[field]);
      });
      worker.addEventListener('error', (event) => reject(new Error(event.message)));
      worker.postMessage(input);
    });
  } finally {
    clearTimeout(timeout);
    worker.terminate();
  }
}

function generationWorker(): Worker {
  return new Worker(new URL('../generation/generationWorker.ts', import.meta.url), { type: 'module' });
}
