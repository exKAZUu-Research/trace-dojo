import { interpreter } from '../../../../interpreter/languages/python';
import { removeAnnotations } from '../../../../interpreter/traceAnnotations';
import { findPythonTraceAnnotations } from '../../../../python/parse';
import { isSameTurtleState } from '../../../fillInBlank/javaProgram';
import { generateExercise } from '../../generate';
import type { ChallengeTarget, Evaluation, GeneratedExercise, GenerationInput } from '../../types';
import { collectPythonCandidates } from './collectCandidates';

export function generatePythonExercise(
  input: GenerationInput
): (GeneratedExercise<ChallengeTarget> & ChallengeTarget) | undefined {
  const result = generateExercise(input, {
    canonicalize: (source) => removeAnnotations(source, findPythonTraceAnnotations(source)),
    collect: collectPythonCandidates,
    evaluate,
    equals: (a, b) =>
      isSameTurtleState(
        { board: a.finalBoard, turtles: a.finalTurtles },
        { board: b.finalBoard, turtles: b.finalTurtles }
      ),
    // Only turtles paint the board, so a program without one leaves nothing for grading to compare.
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
