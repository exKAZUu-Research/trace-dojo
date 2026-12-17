import type { ProgramExecution } from '../../../../interpreter/interpreter';
import { interpreter } from '../../../../interpreter/languages/ruby';
import { removeAnnotations } from '../../../../interpreter/traceAnnotations';
import { isSameTurtleState } from '../../../fillInBlank/javaProgram';
import { generateTurtleExercise, type TurtleExercise } from '../../generateTurtleExercise';
import { supportsRule } from '../../rules';
import type { Candidate, GenerationInput } from '../../types';
import { collectRubyCandidates } from './collectCandidates';

export function generateRubyExercise(input: GenerationInput): TurtleExercise | undefined {
  if (!input.selectors.every((rule) => supportsRule('ruby', rule))) return;
  return generateTurtleExercise(input, interpreter, {
    canonicalize: (source) => removeAnnotations(source, interpreter.findTraceAnnotations(source)),
    collect: (source, rules) => {
      const candidates = collectRubyCandidates(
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
 * Whether the program still reaches its final state with the blank left in. Ruby takes `【1】` for a name and looks
 * names up only when a line runs, so a blank on a line that never runs, on an assignment target nobody reads, or
 * in code whose `NameError` a `rescue` swallows would accept any answer.
 */
function blankIsIgnored(source: string, original: ProgramExecution, { start, end }: Candidate): boolean {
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
