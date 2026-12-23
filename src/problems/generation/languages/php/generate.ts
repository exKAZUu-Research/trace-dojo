import type { Interpreter, ProgramExecution } from '../../../../interpreter/interpreter';
import { interpreter } from '../../../../interpreter/languages/php';
import { removeAnnotations } from '../../../../interpreter/traceAnnotations';
import { isSameTurtleState } from '../../../fillInBlank/javaProgram';
import { generateTurtleExercise, type TurtleExercise } from '../../generateTurtleExercise';
import { supportsRule } from '../../rules';
import type { Candidate, GenerationInput } from '../../types';
import { collectPhpCandidates } from './collectCandidates';

/** Treats a warning as an error: PHP runs on after one, such as for an index out of range or into an integer. */
const strictInterpreter: Interpreter = {
  ...interpreter,
  execute: (source, ...options) => {
    const result = interpreter.execute(source, ...options);
    if (result.kind !== 'executed' || result.uncaughtException !== undefined) return result;
    return { ...result, uncaughtException: /^(?:Warning|Deprecated): .+$/m.exec(result.stdout)?.[0] };
  },
};

export function generatePhpExercise(input: GenerationInput): TurtleExercise | undefined {
  if (!input.selectors.every((rule) => supportsRule('php', rule))) return;
  return generateTurtleExercise(input, strictInterpreter, {
    canonicalize: (source) => removeAnnotations(source, interpreter.findTraceAnnotations(source)),
    collect: (source, rules) => {
      const candidates = collectPhpCandidates(
        source,
        rules.map((rule) => rule.selector)
      );
      if (input.format !== 'fillInBlank') return candidates;
      const original = interpreter.execute(source);
      return candidates.filter((range) => !blankIsIgnored(source, original, range));
    },
    acceptsRepairFailure: (failure) => failure.kind === 'compileError',
  });
}

/**
 * Whether the program still reaches its final state with the blank left in. PHP takes `【1】` for a constant and looks
 * constants up only when a line runs, so a blank on a line that never runs would accept any answer.
 */
function blankIsIgnored(source: string, original: ProgramExecution, { start, end }: Candidate): boolean {
  // `$i【1】` names another variable, so a loop on `$i` would run until the operation limit. The generator already
  // rejects an operator whose removal changes nothing.
  if (/^(?:\+\+|--)$/.test(source.slice(start, end))) return false;
  const blanked = interpreter.execute(`${source.slice(0, start)}【1】${source.slice(end)}`);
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
