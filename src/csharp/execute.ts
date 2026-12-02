import { executeCompiled, type ProgramExecution, type ProgramRun, programRunOf } from '../interpreter/interpreter';
import type { ProgramInput } from '../interpreter/programIo';
import { compileProgram } from './compiler';
import { Evaluator } from './evaluator';
import { runtimeTypeName } from './objects';
import { parseCSharp } from './parse';
import { type CsThrow, Frame, ProgramExit, Runtime } from './runtime';
import { arrayType, namedType, type TypeSymbol } from './types';
import { CsArray, meterStructs, type Value } from './values';

export function executeCSharpProgram(source: string, input?: ProgramInput): ProgramExecution {
  return executeCompiled(
    () => compileProgram(parseCSharp(source)),
    (compiled) => runProgram(new Evaluator(new Runtime(compiled.library, input), compiled))
  );
}

/**
 * Runs the program's entry point.
 *
 * @param onMainExit Called when the entry point returns or throws, while its frame still holds its locals.
 */
export function runProgram(evaluator: Evaluator, onMainExit?: (frame: Frame) => void): ProgramRun {
  const { runtime, program } = evaluator;
  let finalTurtles: ProgramRun['finalTurtles'] = [];
  runtime.onExit = (frame) => {
    if (frame.method !== program.entry || runtime.frames.length > 0) return;
    onMainExit?.(frame);
    runtime.frames.push(frame);
    try {
      runtime.collectGarbage();
    } finally {
      runtime.frames.pop();
    }
    finalTurtles = runtime.world.turtleTraces();
  };
  meterStructs((fieldCount) => runtime.meterStructFields(fieldCount));
  let uncaughtException: string | undefined;
  try {
    uncaughtException = runEntry(evaluator);
  } finally {
    meterStructs(undefined);
  }
  return programRunOf(runtime, uncaughtException, finalTurtles);
}

function runEntry(evaluator: Evaluator): string | undefined {
  const { runtime, program } = evaluator;
  const root = new Frame(runtime, undefined, undefined, new Map(), undefined, 0);
  const entry = program.entry;
  const stringSymbol = runtime.library.specials.get('string') as TypeSymbol;
  const args: Value[] = entry.parameters.length === 0 ? [] : [new CsArray(arrayType(namedType(stringSymbol)), [0], [])];
  try {
    // .NET initializes a type with a static constructor before any of its members runs, so before Main is called.
    runtime.ensureInitialized(entry.owner.declaredType);
    evaluator.invoke(root, entry, undefined, args, undefined, new Map());
    return undefined;
  } catch (error) {
    if (error instanceof ProgramExit) return undefined;
    if (evaluator.isStackOverflow(error)) {
      runtime.io.stderr.write('Stack overflow.\n');
      return 'Stack overflow.';
    }
    const thrown = evaluator.asThrow(error);
    if (!thrown) throw error;
    return describeUncaught(evaluator, thrown);
  }
}

/** Reports an exception that escaped the entry point as .NET does on standard error, and describes it. */
function describeUncaught(evaluator: Evaluator, thrown: CsThrow): string {
  let description: string;
  try {
    description = evaluator.uncaughtText(thrown.exception);
  } catch (error) {
    if (!evaluator.asThrow(error) && !evaluator.isStackOverflow(error)) throw error;
    description = runtimeTypeName(thrown.exception.type);
  }
  evaluator.runtime.io.stderr.write(`Unhandled exception. ${description}\n`);
  return description;
}
