import { GenerationLimitError, MAX_REPLACEMENTS } from '../../limits';

/** Missing arguments and pair swaps model arity and order mistakes; the interpreter checks whether they matter. */
export function argumentListChanges(values: readonly string[], text: string): string[] {
  const count = values.length;
  if (1 + count + (count * (count - 1)) / 2 > MAX_REPLACEMENTS)
    throw new GenerationLimitError('Too many argument permutations');
  const results = [''];
  for (let i = 0; i < count; i++) {
    results.push(values.filter((_, index) => index !== i).join(', '));
    for (let j = i + 1; j < count; j++) {
      const swapped = [...values];
      [swapped[i], swapped[j]] = [swapped[j], swapped[i]];
      results.push(swapped.join(', '));
    }
  }
  return [...new Set(results)].filter((value) => value !== text);
}
