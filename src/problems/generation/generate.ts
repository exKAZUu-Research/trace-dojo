import { Random } from '../../app/utils/random';
import { uniqueCandidates } from './candidates';
import { GenerationLimitError, GenerationTimeoutError, MAX_REPLACEMENTS } from './limits';
import type { Candidate, Evaluation, GeneratedExercise, GenerationAdapter, GenerationInput } from './types';

const MAX_SOURCE_LENGTH = 20_000;
const MAX_CANDIDATES = 2000;
const MAX_TOTAL_REPLACEMENTS = 4096;
const MAX_GENERATION_MILLISECONDS = 3000;

/**
 * Sample distinct source ranges uniformly, then sample valid replacements within the selected range.
 * A blank range is viable unless deleting its text reaches the target, or the adapter's `requiresEffectiveBlank` finds
 * no replacement that matters inside it; a bug range needs a valid replacement.
 * A source whose final state no edit could change yields nothing, since grading against it would accept any answer.
 * A random permutation followed by the first viable range is uniform over viable ranges: mutation count never weights a range.
 * Eligibility is exhaustive and seed-independent. Resource caps reject the whole input, never a prefix of its ranges.
 * Wall-clock timeouts abort generation rather than making machine load decide which range is eligible.
 */
export function generateExercise<T>(
  input: GenerationInput,
  adapter: GenerationAdapter<T>
): GeneratedExercise<T> | undefined {
  if (input.source.length > MAX_SOURCE_LENGTH || input.selectors.length === 0) return;
  const deadline = performance.now() + MAX_GENERATION_MILLISECONDS;
  const source = adapter.canonicalize(input.source);
  const baseline = evaluateWithin({ adapter, deadline }, source);
  if (baseline.kind !== 'success' || !adapter.isJudgeable(baseline.target)) return;
  let candidates: Candidate[];
  try {
    candidates = uniqueCandidates(adapter.collect(source, input.selectors));
  } catch (error) {
    if (error instanceof GenerationLimitError) return;
    throw error;
  }
  if (candidates.length === 0 || exceedsLimits(candidates)) return;
  const random = new Random(input.seed);
  const generation = { adapter, source, target: baseline.target, deadline, candidates };
  for (const candidate of random.shuffle(candidates)) {
    const edit =
      input.format === 'fillInBlank' ? blankEdit(generation, candidate) : bugEdit(generation, candidate, random);
    if (edit)
      return {
        correctProgram: source,
        range: { start: candidate.start, end: candidate.end },
        target: baseline.target,
        ...edit,
      };
  }
  return;
}

function exceedsLimits(candidates: Candidate[]): boolean {
  return (
    candidates.length > MAX_CANDIDATES ||
    candidates.reduce((count, candidate) => count + candidate.replacements.length, 0) > MAX_TOTAL_REPLACEMENTS ||
    candidates.some((c) => c.replacements.length > MAX_REPLACEMENTS)
  );
}

interface Generation<T> {
  adapter: GenerationAdapter<T>;
  /** The canonical correct program. */
  source: string;
  target: T;
  deadline: number;
  candidates: Candidate[];
}
type Edit = Pick<GeneratedExercise<unknown>, 'displayProgram' | 'answer'>;

function blankEdit<T>(generation: Generation<T>, candidate: Candidate): Edit | undefined {
  const { adapter, source, target, candidates } = generation;
  if (
    adapter.requiresEffectiveBlank &&
    !candidates.some(
      (inner) => candidate.start <= inner.start && inner.end <= candidate.end && hasEffectiveEdit(generation, inner)
    )
  )
    return;
  const result = evaluateWithin(generation, replace(source, candidate, ''));
  if (result.kind === 'success' && adapter.equals(target, result.target)) return;
  return { displayProgram: replace(source, candidate, '【1】'), answer: source.slice(candidate.start, candidate.end) };
}

function hasEffectiveEdit<T>(generation: Generation<T>, candidate: Candidate): boolean {
  const { adapter, source, target } = generation;
  return candidate.replacements.some((replacement) => {
    const result = evaluateWithin(generation, replace(source, candidate, replacement));
    return result.kind === 'success' && !adapter.equals(target, result.target);
  });
}

function bugEdit<T>(generation: Generation<T>, candidate: Candidate, random: Random): Edit | undefined {
  const { adapter, source, target } = generation;
  const choices: string[] = [];
  for (const replacement of candidate.replacements) {
    const mutated = replace(source, candidate, replacement);
    if (mutated === source || mutated.length > MAX_SOURCE_LENGTH) continue;
    const result = evaluateWithin(generation, mutated);
    const accepted =
      result.kind === 'success'
        ? !adapter.equals(target, result.target)
        : adapter.acceptsRepairFailure(result, source.slice(candidate.start, candidate.end), replacement);
    if (accepted) choices.push(mutated);
  }
  if (choices.length > 0) return { displayProgram: random.pick(choices) };
}

function evaluateWithin<T>(
  { adapter, deadline }: Pick<Generation<T>, 'adapter' | 'deadline'>,
  source: string
): Evaluation<T> {
  if (performance.now() > deadline) throw new GenerationTimeoutError();
  const result = adapter.evaluate(source);
  if (performance.now() > deadline || result.kind === 'timeout') throw new GenerationTimeoutError();
  return result;
}

function replace(source: string, range: Candidate, replacement: string): string {
  return source.slice(0, range.start) + replacement + source.slice(range.end);
}
