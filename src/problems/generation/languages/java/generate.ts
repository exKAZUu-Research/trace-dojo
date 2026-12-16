import { interpreter } from '../../../../interpreter/languages/java';
import { isSameTurtleState } from '../../../fillInBlank/javaProgram';
import { stripJavaTraceAnnotations } from '../../../fillInBlank/javaSource';
import { generateExercise } from '../../generate';
import type { ChallengeTarget, Evaluation, GeneratedExercise, GenerationInput } from '../../types';
import { collectJavaCandidates } from './collectCandidates';

export function generateJavaExercise(
  input: GenerationInput
): (GeneratedExercise<ChallengeTarget> & ChallengeTarget) | undefined {
  if (input.selectors.some((rule) => rule.context !== undefined)) return;
  const result = generateExercise(input, {
    canonicalize: stripJavaTraceAnnotations,
    collect: (source, rules) =>
      collectJavaCandidates(
        source,
        rules.map((rule) => rule.selector)
      ),
    acceptsRepairFailure: (failure) => failure.kind === 'compileError',
    evaluate,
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

function evaluate(source: string): Evaluation<ChallengeTarget> {
  const result = interpreter.execute(source);
  if (result.kind === 'compileError') return { kind: 'compileError' };
  if (result.kind === 'limitExceeded') return { kind: result.limit === 'time' ? 'timeout' : 'invalid' };
  if (result.uncaughtException) return { kind: 'invalid' };
  return { kind: 'success', target: { finalBoard: result.finalBoard, finalTurtles: result.finalTurtles } };
}
