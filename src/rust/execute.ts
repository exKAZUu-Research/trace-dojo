import { executeCompiled, type ProgramExecution, type ProgramRun, programRunOf } from '../interpreter/interpreter';
import { isHostStackOverflow } from '../interpreter/limits';
import type { ProgramInput } from '../interpreter/programIo';
import { buildProgram, type BuiltProgram } from './build';
import { DEFAULT_SPEC, withFormatSpan } from './fmt';
import { Interpreter } from './interpreter';
import { compileError, type Module } from './items';
import {
  ControlSignal,
  DoublePanic,
  FmtFailure,
  type Frame,
  isProgramPanic,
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
  return executeCompiled(
    () => buildProgram(source),
    (built) => runProgram(new Runtime(input), built, false)
  );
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
    uncaughtException = withFormatSpan(mainFn.ast!.span, () => describeMainResult(interp, result, mainFn.ret));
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
  return programRunOf(runtime, uncaughtException);
}

function describeMainResult(interp: Interpreter, result: Value, type: Type): string | undefined {
  const ret = shallow(resolve(type, true));
  if (ret.kind !== 'adt' || ret.def.builtin !== 'Result' || !(result instanceof EnumValue)) return;
  if (result.variant === 0) return describeMainResult(interp, result.fields[0], ret.args[0]);
  const error = result.fields[0];
  const errorType = resolve(ret.args[1], true);
  // `Termination` for `Result` owns the error, which goes once it is printed, or as a panic printing it unwinds.
  try {
    return interp.runtime.withRoots([error], () => {
      interp.runtime.collectGarbage();
      let text: string;
      try {
        text = interp.formatter.debug(error, errorType, DEFAULT_SPEC, undefined);
      } catch (error_) {
        if (isProgramPanic(error_)) {
          interp.runtime.noteLeaving(error_);
          interp.dropper.drop(error, errorType);
        }
        throw error_;
      }
      try {
        interp.dropper.drop(error, errorType);
      } catch (error_) {
        // The report is printed before the error is dropped, so a panic in its destructor follows it.
        if (isProgramPanic(error_)) return `Error: ${text}\n${describePanic(error_)}`;
        throw error_;
      }
      return `Error: ${text}`;
    });
  } finally {
    interp.runtime.collectGarbage();
  }
}

function describeUncaught(error: unknown, notesBacktrace: boolean): string | undefined {
  if (error instanceof ProcessExit) return describeExit(error, notesBacktrace);
  if (error instanceof UnsupportedAtRun) compileError(error.span, error.message);
  if (error instanceof RustPanic) return describePanic(error, notesBacktrace);
  if (error instanceof StackOverflow || isHostStackOverflow(error)) {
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
  }
  return messages.join('\n\n') || undefined;
}
