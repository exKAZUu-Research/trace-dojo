import type { Interpreter } from '../../../../interpreter/interpreter';
import { interpreter } from '../../../../interpreter/languages/ruby';
import { removeAnnotations } from '../../../../interpreter/traceAnnotations';
import { executeRubyProgram } from '../../../../ruby/run';
import { generateTurtleExercise, type TurtleExercise } from '../../generateTurtleExercise';
import { trialBudget } from '../../limits';
import { supportsRule } from '../../rules';
import type { GenerationInput } from '../../types';
import { collectRubyCandidates } from './collectCandidates';

const trialInterpreter: Interpreter = {
  ...interpreter,
  execute: (source, input) => executeRubyProgram(source, input, trialBudget()),
};

export function generateRubyExercise(input: GenerationInput): TurtleExercise | undefined {
  if (!input.selectors.every((rule) => supportsRule('ruby', rule))) return;
  return generateTurtleExercise(input, trialInterpreter, {
    canonicalize: (source) => removeAnnotations(source, interpreter.findTraceAnnotations(source)),
    collect: (source, rules) =>
      collectRubyCandidates(
        source,
        rules.map((rule) => rule.selector)
      ),
    acceptsRepairFailure: () => false,
    requiresEffectiveBlank: true,
  });
}
