import type { Interpreter } from '../../../../interpreter/interpreter';
import { interpreter } from '../../../../interpreter/languages/php';
import { removeAnnotations } from '../../../../interpreter/traceAnnotations';
import { executePhpProgram } from '../../../../php/run';
import { findPhpWarning } from '../../../fillInBlank/phpWarning';
import { generateTurtleExercise, type TurtleExercise } from '../../generateTurtleExercise';
import { trialBudget } from '../../limits';
import { supportsRule } from '../../rules';
import type { GenerationInput } from '../../types';
import { collectPhpCandidates } from './collectCandidates';

const strictInterpreter: Interpreter = {
  ...interpreter,
  execute: (source, input) => {
    const result = executePhpProgram(source, input, trialBudget());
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
