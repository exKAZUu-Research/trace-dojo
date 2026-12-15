import { runGenerationWorker } from '../../generateInBrowser';
import type { GeneratedProblemSnapshot } from '../../snapshot';
import type { PythonGenerationRequest } from './instantiate';

export async function generatePythonInBrowser(
  request: PythonGenerationRequest
): Promise<{ problemId: string; snapshot: GeneratedProblemSnapshot } | undefined> {
  return await runGenerationWorker(
    new Worker(new URL('generationWorker.ts', import.meta.url), { type: 'module' }),
    request
  );
}
