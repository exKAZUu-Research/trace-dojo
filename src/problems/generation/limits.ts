/** Discovery must abort the whole input, never return a biased prefix when a bound is exceeded. */
export class GenerationLimitError extends Error {}
export const MAX_REPLACEMENTS = 256;
export class GenerationTimeoutError extends Error {
  constructor() {
    super('Exercise generation timed out');
  }
}
