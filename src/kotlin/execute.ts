import { executeCompiled, type ProgramExecution, type ProgramRun, programRunOf } from '../interpreter/interpreter';
import { isHostStackOverflow } from '../interpreter/limits';
import type { ProgramInput } from '../interpreter/programIo';
import type { CompiledProgram } from './compiler';
import { stringOf } from './format';
import { compileKotlinSource, libraryExceptions } from './library';
import { libraryClass } from './natives/registry';
import { Frame, type FunctionInfo, KotlinThrow, ProgramExit, Runtime } from './runtime';
import { KObject, startRunIdentities, type Value } from './values';

export function executeKotlinProgram(source: string, input?: ProgramInput): ProgramExecution {
  return executeCompiled(
    () => compileKotlinSource(source, input?.kotlinSources),
    (compiled) => runProgram(new Runtime(libraryExceptions(), input), compiled)
  );
}

const ROOT_INFO: FunctionInfo = {
  name: '<root>',
  locals: [],
  captures: [],
  slotCount: 0,
  isAtomic: false,
  isLibrary: true,
  isLambda: false,
  showsThis: false,
};

/**
 * Initializes the top-level properties and runs `main` to its end or to the exception that ends the program.
 *
 * @param onMainExit Receives `main`'s frame when it returns or throws, while the frame still holds its variables.
 */
// code-gauge-allow functionNcss -- the parts of the construct this function compiles follow one another, and splitting them would only rename them.
export function runProgram(
  runtime: Runtime,
  program: CompiledProgram,
  onMainExit?: (frame: Frame) => void
): ProgramRun {
  startRunIdentities();
  let finalTurtles: ProgramRun['finalTurtles'] = [];
  const root = new Frame(runtime, ROOT_INFO, [], undefined, undefined);
  runtime.globals = [...program.globalDefaults];
  runtime.onExit = (frame) => {
    if (runtime.frames.length !== 1 || frame.info.isLibrary) return;
    onMainExit?.(frame);
    // Collecting while main's frame still exists keeps the turtles its variables hold.
    runtime.collectGarbage();
    finalTurtles = runtime.world.turtleTraces();
  };
  let uncaughtException: string | undefined;
  try {
    for (const initializer of program.initializers) initializer.run(root);
    const args: Value[] = [];
    if (program.mainTakesArgs) {
      const array = new KObject(libraryClass('kotlin.Array'), 0);
      array.items = [];
      array.arrayComponent = libraryClass('kotlin.String');
      args.push(array);
    }
    const isMainFrame = runtime.onExit;
    runtime.onExit = (frame) => {
      if (frame.info.name === program.main.name && runtime.frames.length === 1) isMainFrame(frame);
    };
    const { main } = program;
    if (main.invokeSuspend) {
      // `suspend fun main` runs as a coroutine that nothing can suspend without a library of coroutines.
      const step = main.invokeSuspend(root, undefined, args, undefined).next();
      if (!step.done) throw new Error('suspend fun main suspended');
    } else (main.invoke as NonNullable<typeof main.invoke>)(root, undefined, args, undefined);
  } catch (error) {
    uncaughtException = describeUncaught(root, error);
  }
  runtime.io.stdout.finishBytes();
  runtime.io.stderr.finishBytes();
  return programRunOf(runtime, uncaughtException, finalTurtles);
}

function describeUncaught(root: Frame, error: unknown): string | undefined {
  if (error instanceof ProgramExit) return undefined;
  if (isHostStackOverflow(error)) return 'java.lang.StackOverflowError';
  if (!(error instanceof KotlinThrow)) throw error;
  try {
    return stringOf(root, error.value);
  } catch (formattingError) {
    // A program's toString() may itself fail, which leaves only the class to describe the exception.
    if (formattingError instanceof KotlinThrow || isHostStackOverflow(formattingError))
      return error.value.cls.qualifiedName;
    throw formattingError;
  }
}
