import type { Interpreter } from '../../../../interpreter/interpreter';
import { interpreter } from '../../../../interpreter/languages/zig';
import { removeAnnotations } from '../../../../interpreter/traceAnnotations';
import { executeZigProgram } from '../../../../zig/execute';
import { generateTurtleExercise, type TurtleExercise } from '../../generateTurtleExercise';
import { trialBudget } from '../../limits';
import { supportsRule } from '../../rules';
import type { GenerationInput } from '../../types';
import { collectZigCandidates } from './collectCandidates';

// Zig rejects the lone `;` that deleting a statement leaves, which would hide that the statement does nothing.
const trialInterpreter: Interpreter = {
  ...interpreter,
  execute: (source, input) => executeZigProgram(source.replaceAll(/^[ \t]*;$/gm, ''), input, trialBudget()),
};

export function generateZigExercise(input: GenerationInput): TurtleExercise | undefined {
  if (!input.selectors.every((rule) => supportsRule('zig', rule))) return;
  return generateTurtleExercise(input, trialInterpreter, {
    canonicalize: (source) => removeAnnotations(source, interpreter.findTraceAnnotations(source)),
    collect: (source, rules) =>
      collectZigCandidates(
        source,
        rules.map((rule) => rule.selector)
      ),
    // Zig rejects an unused variable, a never-mutated `var` and a mismatched type, so a repair that only restores
    // compilation would teach the compiler's rules rather than the lecture's.
    acceptsRepairFailure: () => false,
    requiresEffectiveBlank: true,
  });
}
