import { CompileError } from '../interpreter/diagnostics';
import { ExecutionLimitError } from '../interpreter/limits';
import type { ProgramExecution, ProgramRun } from '../interpreter/program';
import type { ProgramInput } from '../interpreter/programIo';
import { buildProgram, type BuiltProgram } from './build';
import { ThreadResultAbort } from './drops';
import { DEFAULT_SPEC } from './fmt';
import { Interpreter } from './interpreter';
import { compileError, type Module } from './items';
import {
  ControlSignal,
  DoublePanic,
  FmtFailure,
  type Frame,
  OutOfMemory,
  ProcessExit,
  Runtime,
  RustPanic,
  StackOverflow,
  UnsupportedAtRun,
} from './runtime';
import { resolve, shallow, type Type } from './types';
import { EnumValue, type Value } from './values';

export function executeRustProgram(source: string, input?: ProgramInput): ProgramExecution {
  try {
    const built = buildProgram(source);
    return { kind: 'executed', ...runProgram(new Runtime(input), built, false) };
  } catch (error) {
    if (error instanceof CompileError) return { kind: 'compileError', diagnostics: error.diagnostics };
    if (error instanceof ExecutionLimitError) return { kind: 'limitExceeded', limit: error.limit };
    throw error;
  }
}

export function describePanic(panic: RustPanic, notesBacktrace = true, thread = 1): string {
  const note = notesBacktrace ? '\nnote: run with `RUST_BACKTRACE=1` environment variable to display a backtrace' : '';
  const name = thread === 1 ? 'main' : '<unnamed>';
  return `thread '${name}' (${thread}) panicked at ${panic.location()}:\n${panic.message}${note}`;
}

/**
 * Runs `main` to its end, to a panic, or to `std::process::exit`.
 *
 * @param onEnd Receives `main`'s frame on exit while the frame still holds its variables.
 */
export function runProgram(
  runtime: Runtime,
  built: BuiltProgram,
  tracing: boolean,
  onEnd?: (frame: Frame) => void
): ProgramRun {
  const { program, checker } = built;
  const main = (program.root as Module).values.get('main');
  if (main?.binding.kind !== 'fn') throw new Error('No main function');
  const mainFn = main.binding.def;
  const interp = new Interpreter(program, checker, tracing);
  interp.runtime = runtime;
  let uncaughtException: string | undefined;
  try {
    const compiled = interp.compiler.compileFn(mainFn);
    const result = interp.invoke(compiled, new Map(), [], undefined, [], {
      onEnd(frame, returned) {
        onEnd?.(frame);
        runtime.withRoots([returned], () => runtime.collectGarbage());
      },
    });
    uncaughtException = describeMainResult(interp, result, mainFn.ret);
  } catch (error) {
    uncaughtException = describeUncaught(error, !runtime.scheduler?.panicked);
  } finally {
    interp.restoreOperations();
  }
  runtime.finishOutput();
  try {
    runtime.io.files.requireCompleteByteWrites();
  } catch (error) {
    if (error instanceof UnsupportedAtRun) compileError(error.span, error.message);
    throw error;
  }
  return {
    finalBoard: runtime.world.boardText(),
    finalTurtles: runtime.world.turtleTraces(),
    uncaughtException,
    ...runtime.io.output(),
  };
}

function describeMainResult(interp: Interpreter, result: Value, type: Type): string | undefined {
  const ret = shallow(resolve(type, true));
  if (ret.kind !== 'adt' || ret.def.builtin !== 'Result' || !(result instanceof EnumValue)) return;
  if (result.variant === 0) return describeMainResult(interp, result.fields[0], ret.args[0]);
  const error = result.fields[0];
  try {
    return interp.runtime.withRoots([error], () => {
      interp.runtime.collectGarbage();
      return `Error: ${interp.formatter.debug(error, resolve(ret.args[1], true), DEFAULT_SPEC, undefined)}`;
    });
  } finally {
    interp.runtime.collectGarbage();
  }
}

function describeUncaught(error: unknown, notesBacktrace: boolean): string | undefined {
  if (error instanceof ProcessExit) return describeExit(error, notesBacktrace);
  if (error instanceof UnsupportedAtRun) compileError(error.span, error.message);
  if (error instanceof RustPanic) return describePanic(error, notesBacktrace);
  if (error instanceof StackOverflow || (error instanceof RangeError && /call stack/i.test(error.message))) {
    return "\nthread 'main' (1) has overflowed its stack\nfatal runtime error: stack overflow, aborting";
  }
  if (error instanceof OutOfMemory) {
    return `memory allocation of ${error.bytes} bytes failed\nnote: run with \`RUST_BACKTRACE=1\` environment variable to display a backtrace`;
  }
  // An impl's formatting error that nothing above turned into its own panic ends the program as a writer's does.
  if (error instanceof FmtFailure) {
    return describePanic(
      new RustPanic(
        'a formatting trait implementation returned an error when the underlying stream did not',
        { row: 0, col: 0 },
        'core/src/io/write.rs:411:17'
      )
    );
  }
  if (error instanceof ControlSignal) throw new TypeError(`Unexpected ${error.kind} outside its loop or function`);
  throw error;
}

function describeExit(error: ProcessExit, notesBacktrace: boolean): string | undefined {
  const messages = error.precedingPanics
    .toReversed()
    .map(({ panic, thread }, index) => describePanic(panic, notesBacktrace && index === 0, thread));
  const note = notesBacktrace && messages.length === 0;
  if (error instanceof DoublePanic) {
    messages.push(
      describePanic(error.first, note, error.thread),
      `${describePanic(error.second, false, error.thread)}\npanic in a destructor during cleanup\nthread caused non-unwinding panic. aborting.`
    );
  } else if (error instanceof ThreadResultAbort) {
    messages.push(
      `${describePanic(error.panic, note, error.thread)}\nfatal runtime error: thread result panicked on drop, aborting`
    );
  }
  return messages.join('\n\n') || undefined;
}
