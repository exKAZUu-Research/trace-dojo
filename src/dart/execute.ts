import { CompileError } from '../interpreter/diagnostics';
import { ExecutionLimitError } from '../interpreter/limits';
import type { ProgramExecution, ProgramRun } from '../interpreter/program';
import type { ProgramInput } from '../interpreter/programIo';
import type { CompiledProgram } from './compiler';
import { initialGlobals, topLevelFunctionClosure } from './declarationRuntime';
import { isPendingEntryFuture } from './library/nativeAsync';
import { requireFinishedCharacter } from './library/nativeOthers';
import { UnavailableFeatureError } from './library/nativeSupport';
import { parseDart } from './parse';
import { compileProgram, LINKS } from './program';
import { DartThrow, type Frame, ProgramExit, Runtime } from './runtime';
import { coreTypes, interfaceType } from './types';
import { type Callable, DartList, type Value } from './values';

export function executeDartProgram(source: string, input?: ProgramInput): ProgramExecution {
  try {
    const compiled = compileProgram(parseDart(source));
    return { kind: 'executed', ...runProgram(newRuntime(input), compiled) };
  } catch (error) {
    if (error instanceof CompileError) return { kind: 'compileError', diagnostics: error.diagnostics };
    if (error instanceof ExecutionLimitError) return { kind: 'limitExceeded', limit: error.limit };
    throw error;
  }
}

export function newRuntime(input?: ProgramInput): Runtime {
  const runtime = new Runtime(input);
  runtime.links = LINKS;
  return runtime;
}

/**
 * Runs `main` to its end or to an exception that escapes it.
 *
 * @param onMainExit Called when `main` returns or throws, while its frame still holds its locals.
 */
export function runProgram(
  runtime: Runtime,
  program: CompiledProgram,
  onMainExit?: (frame: Frame) => void
): ProgramRun {
  runtime.recordShapes.registerDeclarations(program.recordFieldNames);
  runtime.globals = initialGlobals(program.globals);
  let finalTurtles: ProgramRun['finalTurtles'] = [];
  const recordEnd = (): void => {
    const frame = runtime.frames.at(-1);
    if (frame) onMainExit?.(frame);
    runtime.collectGarbage();
    finalTurtles = runtime.world.turtleTraces();
    // Main's variables stay reached for the work after it, through their cells, which closures that run later may
    // assign, so that the turtles the trace ends with are the ones the variables hold then, as a synchronous run's are.
    if (frame) {
      const cells = [...frame.locals, ...frame.captured];
      runtime.roots.add(() => cells.map((cell) => cell?.v));
    }
  };
  runtime.onMainExit = recordEnd;
  let uncaughtException: string | undefined;
  try {
    const result = runMain(runtime, program);
    runtime.events.run();
    if (isPendingEntryFuture(runtime, result)) {
      uncaughtException = 'Unhandled exception:\nDeadlock: main has an unresolved future with no events left to run.';
    }
  } catch (error) {
    uncaughtException = describeUncaught(runtime, error);
  }
  uncaughtException = unfinishedCharacter(runtime) ?? uncaughtException;
  if (runtime.onMainExit) {
    runtime.onMainExit = undefined;
    finalTurtles = runtime.world.turtleTraces();
  } else if (runtime.events.hasRun) {
    // Callbacks that ran after `main` returned may have moved turtles.
    runtime.collectGarbage();
    finalTurtles = runtime.world.turtleTraces();
  }
  return { finalBoard: runtime.world.boardText(), finalTurtles, uncaughtException, ...runtime.io.output() };
}

/**
 * However the run ends (its end, exit, or an uncaught error), a character its standard streams' bytes left unfinished
 * is reported, since the VM writes the bytes as they are, which the run's text output cannot hold.
 */
function unfinishedCharacter(runtime: Runtime): string | undefined {
  try {
    requireFinishedCharacter(runtime, false);
    requireFinishedCharacter(runtime, true);
    return undefined;
  } catch (error) {
    return describeUncaught(runtime, error);
  }
}

function runMain(runtime: Runtime, program: CompiledProgram): Value {
  const { main } = program;
  if (main.type.typeParams.length > 0) {
    return runtime.callValue(
      topLevelFunctionClosure(runtime, main),
      { positional: [], named: undefined, invocation: 'dynamic' },
      [],
      undefined
    );
  }
  const args: Value[] = [];
  if (program.mainTakesArguments) args.push(new DartList(coreTypes.list, interfaceType(coreTypes.string), [], true));
  if (main.type.positional.length > 1) args.push(undefined);
  return (main.impl as Callable)(
    runtime,
    undefined,
    { positional: args, named: undefined, invocation: 'dynamic' },
    [],
    undefined
  );
}

function describeUncaught(runtime: Runtime, error: unknown): string | undefined {
  if (error instanceof ProgramExit) return undefined;
  if (error instanceof UnavailableFeatureError) return error.message;
  if (isHostStackOverflow(error)) return 'Unhandled exception:\nStack Overflow';
  if (!(error instanceof DartThrow)) throw error;
  runtime.frames.length = 0;
  try {
    const text = runtime.invoke(error.value, 'toString', { positional: [], named: undefined }, [], undefined);
    return `Unhandled exception:\n${typeof text === 'string' ? text : LINKS.stringify(runtime, text)}`;
  } catch (formattingError) {
    // An exit or a rejection while the error's toString runs ends the run as it would anywhere else.
    if (formattingError instanceof ProgramExit || formattingError instanceof UnavailableFeatureError) {
      return describeUncaught(runtime, formattingError);
    }
    if (formattingError instanceof DartThrow || isHostStackOverflow(formattingError)) {
      return 'Unhandled exception:\n<Received error while converting exception to string>';
    }
    throw formattingError;
  }
}

/** The host's stack can run out before Dart's call depth limit when each call nests many expressions. */
function isHostStackOverflow(error: unknown): boolean {
  return error instanceof RangeError && /call stack/i.test(error.message);
}
