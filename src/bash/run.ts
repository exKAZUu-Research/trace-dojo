import { executeCompiled, type ProgramExecution, type ProgramRun, programRunOf } from '../interpreter/interpreter';
import { type ExecutionBudget, ExecutionLimitError } from '../interpreter/limits';
import type { ProgramInput } from '../interpreter/programIo';
import type { Program } from './ast';
import { parseBash } from './parse';
import { DeadlockError, type Frame, Runtime } from './runtime';
import { Shell } from './shell';
import { TurtleError } from './turtle';
import { UnsupportedFeatureError } from './unsupported';

export function executeBashProgram(source: string, input?: ProgramInput, budget?: ExecutionBudget): ProgramExecution {
  return executeCompiled(
    () => parseBash(source),
    (program) => runProgram(new Shell(new Runtime(input, budget)), program)
  );
}

/**
 * Runs a program to its end, or to an error that stops it: a turtle's error, or a feature this environment lacks.
 *
 * @param onEnd Called when the program ends, with the top level's frame, while the shell still holds its variables.
 */
export function runProgram(shell: Shell, program: Program, onEnd?: (frame: Frame) => void): ProgramRun {
  const { runtime } = shell;
  let uncaughtException: string | undefined;
  try {
    shell.runProgram(program);
  } catch (error) {
    if (error instanceof TurtleError) uncaughtException = error.report;
    else if (error instanceof UnsupportedFeatureError || error instanceof DeadlockError) {
      uncaughtException = error.message;
    } else if (isHostStackOverflow(error)) throw new ExecutionLimitError('operations');
    else throw error;
  }
  onEnd?.(runtime.frames[0]);
  return programRunOf(runtime, uncaughtException);
}

/** Whether the host ran out of stack, which deeply nested expansions can exhaust before the call depth limit. */
function isHostStackOverflow(error: unknown): boolean {
  return error instanceof RangeError && /call stack/i.test(error.message);
}
