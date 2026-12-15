import type { PythonGenerationRequest } from './instantiate';

// Register before loading the grammar: the caller can post its request while WASM is still initializing.
globalThis.addEventListener('message', (event: MessageEvent<PythonGenerationRequest>) => {
  void generate(event.data);
});

async function generate(request: PythonGenerationRequest): Promise<void> {
  try {
    const { generatePythonChallenge } = await import('./instantiate');
    globalThis.postMessage({ result: generatePythonChallenge(request) });
  } catch (error) {
    globalThis.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
}
