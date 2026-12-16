import { isHostStackOverflow } from '../interpreter/limits';
import { UnsupportedFeatureError } from './unsupported';

export { isHostStackOverflow };

/** The depth of a syntax tree this grader evaluates within any host's stack; deeper code may exhaust it. */
export const SAFE_NESTING_DEPTH = 300;

/**
 * The error of a program nested more deeply than the host's stack lets this grader parse or evaluate, which CPython
 * runs up to its parser's limits.
 */
export function deepNestingError(): UnsupportedFeatureError {
  return new UnsupportedFeatureError('この採点環境で扱える深さを超えて入れ子にした式や文');
}
