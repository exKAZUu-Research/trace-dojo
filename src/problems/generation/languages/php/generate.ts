import type { Interpreter } from '../../../../interpreter/interpreter';
import { interpreter } from '../../../../interpreter/languages/php';
import { ExecutionBudget } from '../../../../interpreter/limits';
import { removeAnnotations } from '../../../../interpreter/traceAnnotations';
import { executePhpProgram } from '../../../../php/run';
import { findPhpWarning } from '../../../fillInBlank/phpWarning';
import { generateTurtleExercise, type TurtleExercise } from '../../generateTurtleExercise';
import { supportsRule } from '../../rules';
import type { GenerationInput } from '../../types';
import { collectPhpCandidates } from './collectCandidates';

/**
 * Far more than a problem needs. A blank or a bug often makes a loop endless, and running a few of those to the
 * interpreter's own limit would use up the generator's time on a slow machine.
 */
const MAX_OPERATIONS = 20_000;

const strictInterpreter: Interpreter = {
  ...interpreter,
  execute: (source, input) => {
    const result = executePhpProgram(source, input, new ExecutionBudget(undefined, MAX_OPERATIONS));
    if (result.kind !== 'executed' || result.uncaughtException !== undefined) return result;
    return { ...result, uncaughtException: findPhpWarning(result.stdout) };
  },
};

export function generatePhpExercise(input: GenerationInput): TurtleExercise | undefined {
  if (!input.selectors.every((rule) => supportsRule('php', rule))) return;
  return generateTurtleExercise(input, strictInterpreter, {
    canonicalize: (source) => removeAnnotations(source, interpreter.findTraceAnnotations(source)),
    collect: (source, rules) =>
      collectPhpCandidates(
        source,
        rules.map((rule) => rule.selector)
      ),
    acceptsRepairFailure: (failure) => failure.kind === 'compileError',
    requiresEffectiveBlank: true,
  });
}
