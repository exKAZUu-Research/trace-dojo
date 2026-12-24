import { GenerationLimitError, MAX_REPLACEMENTS } from './limits';

/** Missing arguments and pair swaps model arity and order mistakes; the interpreter checks whether they matter. */
export function argumentListChanges(values: readonly string[], text: string, separator = ', '): string[] {
  const count = values.length;
  if (1 + count + (count * (count - 1)) / 2 > MAX_REPLACEMENTS)
    throw new GenerationLimitError('Too many argument permutations');
  const results = [''];
  for (let i = 0; i < count; i++) {
    results.push(values.filter((_, index) => index !== i).join(separator));
    for (let j = i + 1; j < count; j++) {
      const swapped = [...values];
      swapped[i] = values[j];
      swapped[j] = values[i];
      results.push(swapped.join(separator));
    }
  }
  return [...new Set(results)].filter((value) => value !== text);
}
