import type { Interpreter } from '../../interpreter/interpreter';
import { isSameTurtleState } from '../fillInBlank/javaProgram';
import { generateExercise } from './generate';
import type { Candidate, ChallengeTarget, Evaluation, GeneratedExercise, GenerationInput, Selector } from './types';

interface TurtleLanguage {
  interpreter: Interpreter;
  canonicalize: (source: string) => string;
  collect: (source: string, selectors: readonly Selector[]) => Candidate[];
}

/** Generates an exercise whose learner must leave the turtles and board as the correct program does. */
export function generateTurtleExercise(
  input: GenerationInput,
  language: TurtleLanguage
): (GeneratedExercise<ChallengeTarget> & ChallengeTarget) | undefined {
  if (input.selectors.some((rule) => rule.context !== undefined)) return;
  const result = generateExercise(input, {
    canonicalize: language.canonicalize,
    collect: (source, rules) =>
      language.collect(
        source,
        rules.map((rule) => rule.selector)
      ),
    acceptsRepairFailure: (failure) => failure.kind === 'compileError',
    evaluate: (source) => evaluate(language.interpreter, source),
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
  if (result.uncaughtException) return { kind: 'invalid' };
  return { kind: 'success', target: { finalBoard: result.finalBoard, finalTurtles: result.finalTurtles } };
}
