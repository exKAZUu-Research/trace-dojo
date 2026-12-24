import { executeCompiled, type ProgramExecution, type ProgramRun, programRunOf } from '../interpreter/interpreter';
import type { ExecutionBudget } from '../interpreter/limits';
import type { ProgramInput } from '../interpreter/programIo';
import type { Program } from './ast';
import { bootstrap } from './bootstrap';
import { describeException } from './describe';
import { runAtExit } from './exitHandlers';
import { initializeInternedIds } from './internedIds';
import { consumeStackOverflow, evalBody, runToEnd } from './interp';
import { makeData } from './libData';
import { parseRuby } from './parse';
import {
  BreakSignal,
  ExitSignal,
  Frame,
  NextSignal,
  RetrySignal,
  ReturnSignal,
  RubyError,
  Runtime,
  Scope,
  ThrowSignal,
  UnsupportedFeatureError,
  withRuntime,
} from './runtime';
import { isA } from './values';

import './library';

export function executeRubyProgram(source: string, input?: ProgramInput, budget?: ExecutionBudget): ProgramExecution {
  return executeCompiled(
    () => parseRuby(source),
    (program) => runProgram(new Runtime(input, budget), program)
  );
}

/**
 * Runs a program to its end or to an exception that escapes it.
 *
 * @param onEnd Called when the program ends, while its frame still holds its variables.
 */
// code-gauge-allow functionCognitiveComplexity -- The ordered cases for Ruby execution lifecycle share state; splitting them solely for the metric would hide their sequencing.
// code-gauge-allow functionNcss -- The ordered cases for Ruby execution lifecycle share state; splitting them solely for the metric would hide their sequencing.
export function runProgram(runtime: Runtime, program: Program, onEnd?: (frame: Frame) => void): ProgramRun {
  return withRuntime(runtime, () => {
    bootstrap(runtime);
    initializeInternedIds(program);
    for (const warning of program.warnings ?? [])
      runtime.io.stderr.write(`main.rb:${warning.row + 1}: warning: ${warning.message}\n`);
    runtime.frozenStringLiterals = program.frozenStringLiterals ?? false;
    const frame = new Frame('main', runtime.mainObject, new Scope(), [runtime.c.Object], undefined, false, false, {});
    frame.defaultVisibility = 'private';
    runtime.pushFrame(frame);
    try {
      let mainError: unknown;
      if (program.data !== undefined)
        runtime.c.Object.constants.set('DATA', makeData(program.data, program.dataFile ?? program.data));
      try {
        runToEnd(evalBody(program.body, frame));
      } catch (error) {
        if (error instanceof RubyError) runtime.globals.set('$!', error.exception);
        else consumeStackOverflow(error);
        mainError = error;
      }
      let hookErrors: unknown[] = [];
      try {
        hookErrors = runToEnd(runAtExit());
      } catch (error) {
        if (
          error instanceof RubyError ||
          error instanceof ExitSignal ||
          error instanceof UnsupportedFeatureError ||
          consumeStackOverflow(error)
        )
          hookErrors.push(error);
        else throw error;
      }
      const messages = (mainError === undefined ? hookErrors : [...hookErrors, mainError])
        .map((error) => describeUncaught(runtime, error, frame))
        .filter(Boolean);
      const uncaughtException = messages.length > 0 ? messages.join('\n') : undefined;
      onEnd?.(frame);
      runtime.collectGarbage();
      return programRunOf(runtime, uncaughtException);
    } finally {
      frame.extra.finished = true;
      runtime.popFrame();
    }
  });
}

function describeUncaught(runtime: Runtime, error: unknown, frame: Frame): string | undefined {
  if (error instanceof UnsupportedFeatureError) return error.message;
  if (consumeStackOverflow(error)) return 'stack level too deep (SystemStackError)';
  if (error instanceof ExitSignal) return undefined;
  if (error instanceof ReturnSignal && error.target === frame) return undefined;
  if (error instanceof RubyError) {
    if (isA(error.exception, runtime.c.SystemExit)) return undefined;
    if (error.exception.internal?.get('hookReturn') === true) return 'unexpected return';
    return describeException(error.exception);
  }
  if (error instanceof ThrowSignal || error instanceof BreakSignal || error instanceof NextSignal) {
    throw new TypeError('A control signal escaped the program');
  }
  if (error instanceof RetrySignal) throw new TypeError('A retry escaped its rescue clause');
  throw error;
}
