import { executeBashProgram } from '../../../../bash/run';
import type { Interpreter, ProgramExecution } from '../../../../interpreter/interpreter';
import { interpreter } from '../../../../interpreter/languages/bash';
import { ExecutionBudget } from '../../../../interpreter/limits';
import { removeAnnotations } from '../../../../interpreter/traceAnnotations';
import { isSameTurtleState } from '../../../fillInBlank/javaProgram';
import { generateTurtleExercise, type TurtleExercise } from '../../generateTurtleExercise';
import { supportsRule } from '../../rules';
import type { Candidate, GenerationInput } from '../../types';
import { collectBashCandidates } from './collectCandidates';

/**
 * Far more than a problem needs. A blank or a bug often makes a loop endless, and running a few of those to the
 * interpreter's own limit would use up the generator's time on a slow machine.
 */
const MAX_OPERATIONS = 20_000;

/** Bash reports a misspelled command or a broken expression and runs on, so a run that reports one counts as failed. */
const strictInterpreter: Interpreter = {
  ...interpreter,
  execute: (source, input) => {
    const result = executeBashProgram(source, input, new ExecutionBudget(undefined, MAX_OPERATIONS));
    if (result.kind !== 'executed' || result.uncaughtException !== undefined) return result;
    return { ...result, uncaughtException: result.stderr || undefined };
  },
};

export function generateBashExercise(input: GenerationInput): TurtleExercise | undefined {
  if (!input.selectors.every((rule) => supportsRule('bash', rule))) return;
  return generateTurtleExercise(input, strictInterpreter, {
    canonicalize: (source) => removeAnnotations(source, interpreter.findTraceAnnotations(source)),
    collect: (source, rules) => {
      const candidates = collectBashCandidates(
        source,
        rules.map((rule) => rule.selector)
      );
      if (input.format !== 'fillInBlank') return candidates;
      const original = strictInterpreter.execute(source);
      return candidates.filter((range) => !blankIsIgnored(source, original, range));
    },
    // A bug must leave a program that runs to its end, since an error message would point at the line to repair.
    acceptsRepairFailure: () => false,
  });
}

/**
 * Whether the program still reaches its final state with the blank left in. Bash takes `【1】` for text and looks
 * commands up only when a line runs, so a blank in a comparison that fails anyway or on a line that never runs would
 * accept any answer.
 */
function blankIsIgnored(source: string, original: ProgramExecution, { start, end }: Candidate): boolean {
  const blanked = strictInterpreter.execute(`${source.slice(0, start)}【1】${source.slice(end)}`);
  return (
    original.kind === 'executed' &&
    blanked.kind === 'executed' &&
    blanked.uncaughtException === undefined &&
    isSameTurtleState(
      { board: original.finalBoard, turtles: original.finalTurtles },
      { board: blanked.finalBoard, turtles: blanked.finalTurtles }
    )
  );
}
