import { Random } from '../../app/utils/random';
import { uniqueCandidates } from './candidates';
import { GenerationLimitError, MAX_REPLACEMENTS } from './limits';
import type { Candidate, Evaluation, GeneratedExercise, GenerationAdapter, GenerationInput } from './types';

const MAX_SOURCE_LENGTH = 20_000;
const MAX_CANDIDATES = 2000;
const MAX_TOTAL_REPLACEMENTS = 4096;
const MAX_GENERATION_MILLISECONDS = 3000;

/**
 * Sample distinct source ranges uniformly, then sample valid replacements within the selected range.
 * A blank range is viable unless deleting its text already reaches the target; a bug range needs a valid replacement.
 * A source whose final state no edit could change yields nothing, since grading against it would accept any answer.
 * A random permutation followed by the first viable range is uniform over viable ranges: mutation count never weights a range.
 * Eligibility is exhaustive and seed-independent. Resource caps reject the whole input, never a prefix of its ranges.
 * Wall-clock timeouts abort generation rather than making machine load decide which range is eligible.
 */
// code-gauge-allow functionCognitiveComplexity -- Each early return rejects an input that no range of it can serve, and splitting them would scatter the eligibility contract above.
export function generateExercise<T>(
  input: GenerationInput,
  adapter: GenerationAdapter<T>
): GeneratedExercise<T> | undefined {
  if (input.source.length > MAX_SOURCE_LENGTH || input.selectors.length === 0) return;
  const deadline = performance.now() + MAX_GENERATION_MILLISECONDS;
  const source = adapter.canonicalize(input.source);
  const baseline = adapter.evaluate(source);
  if (baseline.kind !== 'success' || !adapter.isJudgeable(baseline.target)) return;
  let candidates: Candidate[];
  try {
    candidates = uniqueCandidates(adapter.collect(source, input.selectors));
  } catch (error) {
    if (error instanceof GenerationLimitError) return;
    throw error;
  }
  if (candidates.length === 0 || exceedsLimits(candidates) || performance.now() > deadline) return;
  const random = new Random(input.seed);
  const generation = { adapter, source, target: baseline.target, deadline };
  for (const candidate of random.shuffle(candidates)) {
    const edit =
      input.format === 'fillInBlank' ? blankEdit(generation, candidate) : bugEdit(generation, candidate, random);
    if (edit === 'timeout') return;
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
}
type Edit = Pick<GeneratedExercise<unknown>, 'displayProgram' | 'answer'>;

/** The blank of `candidate`, or undefined when deleting its text already reaches the target, so any answer would pass. */
function blankEdit<T>(generation: Generation<T>, candidate: Candidate): Edit | 'timeout' | undefined {
  const { adapter, source, target } = generation;
  const deleted = evaluateWithin(generation, replace(source, candidate, ''));
  if (!deleted) return 'timeout';
  if (deleted.kind === 'success' && adapter.equals(target, deleted.target)) return;
  return { displayProgram: replace(source, candidate, '【1】'), answer: source.slice(candidate.start, candidate.end) };
}

function bugEdit<T>(generation: Generation<T>, candidate: Candidate, random: Random): Edit | 'timeout' | undefined {
  const { adapter, source, target } = generation;
  const choices: string[] = [];
  for (const replacement of candidate.replacements) {
    const mutated = replace(source, candidate, replacement);
    if (mutated === source || mutated.length > MAX_SOURCE_LENGTH) continue;
    const result = evaluateWithin(generation, mutated);
    if (!result) return 'timeout';
    const accepted =
      result.kind === 'success'
        ? !adapter.equals(target, result.target)
        : adapter.acceptsRepairFailure(result, source.slice(candidate.start, candidate.end), replacement);
    if (accepted) choices.push(mutated);
  }
  if (choices.length > 0) return { displayProgram: random.pick(choices) };
}

/** Evaluates `source`, or returns undefined when generation ran out of time so that no range is judged by machine load. */
function evaluateWithin<T>({ adapter, deadline }: Generation<T>, source: string): Evaluation<T> | undefined {
  if (performance.now() > deadline) return;
  const result = adapter.evaluate(source);
  if (performance.now() > deadline || result.kind === 'timeout') return;
  return result;
}

function replace(source: string, range: Candidate, replacement: string): string {
  return source.slice(0, range.start) + replacement + source.slice(range.end);
}
