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

// The first run compiles Haskell's standard library, which takes a large part of the time limit that generation starts to
// count later. Every generation in a browser is a first run, since it has a worker of its own.
interpreter.execute('main :: IO ()\nmain = return ()');

/**
 * The operations an edit may run. Every challenge source runs in under a thousand, while an edit that recurses forever
 * through `前に進めるか` takes this interpreter about two seconds to stop: each call collects garbage over the whole
 * evaluation stack, which keeps the frames of tail calls, so that time would exhaust what generating one exercise may
 * take.
 */
const MAX_EDIT_OPERATIONS = 20_000;

// code-gauge-allow duplicateLines -- Each language binds its own interpreter and collector to the shared generation.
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
      requiresEffectiveBlank: true,
    }
  );
}

function executeEdit(source: string): ProgramExecution {
  return executeCompiled(
    () => compileProgram(source),
    (compiled) => runProgram(new Runtime(undefined, new ExecutionBudget(undefined, MAX_EDIT_OPERATIONS)), compiled)
  );
}
