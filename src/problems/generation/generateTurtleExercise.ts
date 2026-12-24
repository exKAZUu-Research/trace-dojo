import type { Interpreter } from '../../interpreter/interpreter';
import { isSameTurtleState } from '../fillInBlank/javaProgram';
import { generateExercise } from './generate';
import type { ChallengeTarget, Evaluation, GeneratedExercise, GenerationAdapter, GenerationInput } from './types';

export type TurtleExercise = GeneratedExercise<ChallengeTarget> & ChallengeTarget;

export function generateTurtleExercise(
  input: GenerationInput,
  interpreter: Interpreter,
  syntax: Pick<
    GenerationAdapter<ChallengeTarget>,
    'canonicalize' | 'collect' | 'acceptsRepairFailure' | 'requiresEffectiveBlank'
  >
): TurtleExercise | undefined {
  const result = generateExercise(input, {
    ...syntax,
    evaluate: (source) => evaluate(interpreter, source),
    equals: (a, b) =>
      isSameTurtleState(
        { board: a.finalBoard, turtles: a.finalTurtles },
        { board: b.finalBoard, turtles: b.finalTurtles }
      ),
    isJudgeable: (target) => target.finalTurtles.length > 0,
  });
  if (!result) return;
  return { ...result, ...result.target };
}

function evaluate(interpreter: Interpreter, source: string): Evaluation<ChallengeTarget> {
  const result = interpreter.execute(source);
  if (result.kind === 'compileError') return { kind: 'compileError' };
  if (result.kind === 'limitExceeded') return { kind: result.limit === 'time' ? 'timeout' : 'invalid' };
  if (result.uncaughtException !== undefined) return { kind: 'invalid', uncaughtException: result.uncaughtException };
  return { kind: 'success', target: { finalBoard: result.finalBoard, finalTurtles: result.finalTurtles } };
}
