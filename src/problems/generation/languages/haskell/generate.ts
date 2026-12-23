import { compileProgram } from '../../../../haskell/compile';
import { runProgram } from '../../../../haskell/run';
import { Runtime } from '../../../../haskell/runtime';
import { executeCompiled, type ProgramExecution } from '../../../../interpreter/interpreter';
import { interpreter } from '../../../../interpreter/languages/haskell';
import { ExecutionBudget } from '../../../../interpreter/limits';
import { removeAnnotations } from '../../../../interpreter/traceAnnotations';
import { generateTurtleExercise, type TurtleExercise } from '../../generateTurtleExercise';
import { supportsRule } from '../../rules';
import type { GenerationInput } from '../../types';
import { collectHaskellCandidates } from './collectCandidates';

/**
 * The operations an edit may run. Every challenge source runs in under a thousand, while an edit that never ends
 * (such as `[1 ..]` left by a blank over a range's bound) would take this interpreter seconds to reach the general
 * limit, which would exhaust the time that generating one exercise may take.
 */
const MAX_EDIT_OPERATIONS = 20_000;

export function generateHaskellExercise(input: GenerationInput): TurtleExercise | undefined {
  if (!input.selectors.every((rule) => supportsRule('haskell', rule))) return;
  return generateTurtleExercise(
    input,
    { ...interpreter, execute: executeEdit },
    {
      canonicalize: (source) => removeAnnotations(source, interpreter.findTraceAnnotations(source)),
      collect: (source, rules) =>
        collectHaskellCandidates(
          source,
          rules.map((rule) => rule.selector)
        ),
      // A repair that only fixes a type error or a shifted layout would teach the type checker rather than the lecture.
      acceptsRepairFailure: () => false,
    }
  );
}

function executeEdit(source: string): ProgramExecution {
  return executeCompiled(
    () => compileProgram(source),
    (compiled) => runProgram(new Runtime(undefined, new ExecutionBudget(undefined, MAX_EDIT_OPERATIONS)), compiled)
  );
}
