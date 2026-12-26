import { executeCompiled, type ProgramExecution, type ProgramRun, programRunOf } from '../interpreter/interpreter';
import { isHostStackOverflow } from '../interpreter/limits';
import type { ProgramInput } from '../interpreter/programIo';
import type { Value } from './arith';
import { type CompiledProgram, Compiler } from './compiler';
import type { CompileOptions } from './compilerBase';
import { CRuntimeError, ProgramAbort, ProgramExit } from './errors';
import { libraryEntry } from './library';
import { cString } from './library/support';
import { parseC } from './parse';
import { type Frame, Runtime, storeValue } from './runtime';
import { alignOf, CHAR_POINTER, INT, pointerTo, sizeOf } from './types';

export function executeCProgram(source: string, input?: ProgramInput): ProgramExecution {
  return executeCompiled(
    () => compileC(source),
    (program) => runProgram(new Runtime(input), program)
  );
}

export function compileC(source: string, options: CompileOptions = {}): CompiledProgram {
  return new Compiler(options, libraryEntry).compile(parseC(source));
}

/** The name `argv[0]` holds, since the real one depends on where the program was built. */
const PROGRAM_NAME = './main';

/**
 * Lays out the program's memory, initializes its static variables, and runs `main` to its end or to an error that ends
 * the program.
 *
 * @param onEnd Receives `main`'s frame when it returns, while the frame still holds its variables.
 */
export function runProgram(runtime: Runtime, program: CompiledProgram, onEnd?: (frame: Frame) => void): ProgramRun {
  let uncaughtException: string | undefined;
  try {
    try {
      setUp(runtime, program);
      callMain(runtime, program, onEnd);
      exitWith(runtime);
    } catch (error) {
      if (!(error instanceof ProgramExit)) throw error;
    }
    runtime.flushStreams();
  } catch (error) {
    uncaughtException = describeUncaught(error);
  }
  runtime.flushOutput();
  return programRunOf(runtime, uncaughtException);
}

function setUp(runtime: Runtime, program: CompiledProgram): void {
  for (const fn of program.functions) {
    const block = runtime.allocate(1, 'text');
    block.isReadOnly = true;
    block.target = fn;
    fn.address = block.base;
    runtime.functions.set(block.base, fn);
  }
  runtime.literals = program.strings.map((bytes) => runtime.stringLiteral(bytes));
  runtime.globals = program.globals.map((global) => {
    const hasStorage = global.isUsed !== false && (global.isDefined || global.header !== undefined);
    const block = runtime.allocate(
      hasStorage ? Math.max(sizeOf(global.type), 1) : 0,
      'data',
      Math.max(alignOf(global.type), global.alignment ?? 0)
    );
    block.initialized.fill(255);
    block.type = global.type;
    block.name = global.name;
    return block;
  });
  const files = {
    stdin: runtime.addStream(runtime.standardStreams.stdin),
    stdout: runtime.addStream(runtime.standardStreams.stdout),
    stderr: runtime.addStream(runtime.standardStreams.stderr),
  };
  for (const [index, global] of program.globals.entries()) {
    const block = runtime.globals[index];
    if (global.name in files && !global.isDefined) {
      storeValue(runtime, block.base, global.type, files[global.name as keyof typeof files]);
    }
    if (global.name === 'errno' && !global.isDefined) runtime.errnoAddress = block.base;
  }
  initializeGlobals(runtime, program);
}

function initializeGlobals(runtime: Runtime, program: CompiledProgram): void {
  for (const [index, global] of program.globals.entries())
    if (global.isUsed !== false) global.initialize?.(runtime, runtime.globals[index]);
}

function callMain(runtime: Runtime, program: CompiledProgram, onEnd: ((frame: Frame) => void) | undefined): void {
  const { main } = program;
  const args: Value[] = [];
  const types = [];
  if ((main.type.params ?? []).length === 2) {
    const name = runtime.stringLiteral(cString(PROGRAM_NAME));
    const argv = runtime.allocate(16, 'stack');
    storeValue(runtime, argv.base, CHAR_POINTER, name.base);
    storeValue(runtime, argv.base + 8, CHAR_POINTER, 0);
    args.push(1, argv.base);
    types.push(INT, pointerTo(CHAR_POINTER));
  }
  // The turtles that main's variables still reach when it ends are the final ones, as in Java.
  runtime.call(main, args, types, undefined, (frame) => {
    onEnd?.(frame);
    runtime.collectGarbage();
  });
}

/** Ends the program as returning from main does: `exit` runs the functions `atexit` registered. */
function exitWith(runtime: Runtime): void {
  while (runtime.exitHandlers.length > 0) {
    const address = runtime.exitHandlers.pop() as number;
    const fn = runtime.functions.get(address);
    if (fn) runtime.call(fn, [], [], undefined);
  }
}

function describeUncaught(error: unknown): string | undefined {
  // exit ends the program as Java's System.exit does, which the trace and the grader do not count as a failure.
  if (error instanceof ProgramExit) return undefined;
  if (error instanceof ProgramAbort || error instanceof CRuntimeError) return error.message;
  if (isHostStackOverflow(error)) {
    return new CRuntimeError('stackOverflow').message;
  }
  throw error;
}
