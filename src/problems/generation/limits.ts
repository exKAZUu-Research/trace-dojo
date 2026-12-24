import { ExecutionBudget } from '../../interpreter/limits';

/** Discovery must abort the whole input, never return a biased prefix when a bound is exceeded. */
export class GenerationLimitError extends Error {}
export const MAX_REPLACEMENTS = 256;
export class GenerationTimeoutError extends Error {
  override message = 'Exercise generation timed out';
}

/**
 * Far more than a problem needs. A blank or a bug often makes a loop endless, and running a few of those to the
 * interpreter's own limit would use up the generator's time on a slow machine.
 */
const MAX_TRIAL_OPERATIONS = 20_000;

/** Bounds one run of a program that generation only tries out. */
export const trialBudget = (): ExecutionBudget => new ExecutionBudget(undefined, MAX_TRIAL_OPERATIONS);
