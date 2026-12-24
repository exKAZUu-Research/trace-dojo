import { executeCompiled, type ProgramExecution, type ProgramRun, programRunOf } from '../interpreter/interpreter';
import { type ExecutionBudget, isHostStackOverflow } from '../interpreter/limits';
import type { ProgramInput } from '../interpreter/programIo';
import { type CompiledProgram, compileSource } from './compiler';
import { ExitSignal, processInit } from './library/std';
import { withMemoryAccounting } from './memoryAccounting';
import { MemoryFault } from './memoryFault';
import {
  BranchQuotaExceeded,
  CompileTimeCallDepthExceeded,
  type Frame,
  OutOfMemory,
  Runtime,
  StackOverflow,
  ZigPanic,
} from './runtime';
import { UnavailableOperation } from './unavailable';
import { ErrorValue } from './values';

export function executeZigProgram(source: string, input?: ProgramInput, budget?: ExecutionBudget): ProgramExecution {
  return executeCompiled(
    () => compileSource(source),
    (compiled) => runProgram(new Runtime(input, budget), compiled)
  );
}

/**
 * Runs `main` to its end, to an error it returns, or to a panic.
 *
 * @param onEnd Receives `main`'s frame when it returns, while the frame still holds its variables.
 */
export function runProgram(runtime: Runtime, program: CompiledProgram, onEnd?: (frame: Frame) => void): ProgramRun {
  runtime.bufferMemory = program.bufferMemory;
  return withMemoryAccounting(
    {
      space: program.bufferMemory,
      spend: (cost) => runtime.spend(cost),
      reserve: (count) => runtime.reserveStorage(count),
    },
    () => executeMain(runtime, program, onEnd)
  );
}

function executeMain(runtime: Runtime, program: CompiledProgram, onEnd?: (frame: Frame) => void): ProgramRun {
  for (const global of program.globals) runtime.globals.push(global);
  const { main } = program;
  let uncaughtException: string | undefined;
  try {
    const body = main.body;
    if (!body) throw new Error('main is not compiled');
    const result = runtime.withFrame(main, undefined, undefined, (frame) => {
      if (program.mainTakesInit) frame.slots[main.paramSlots[0]] = processInit();
      try {
        return body(frame);
      } finally {
        onEnd?.(frame);
        runtime.collectGarbage();
      }
    });
    if (result instanceof ErrorValue) uncaughtException = `error: ${result.name}`;
  } catch (error) {
    uncaughtException = describeUncaught(error);
  }
  try {
    runtime.finishOutput();
  } catch (error) {
    const finishError = describeUncaught(error);
    uncaughtException ??= finishError;
  }
  return programRunOf(runtime, uncaughtException);
}

function describeUncaught(error: unknown): string | undefined {
  if (error instanceof MemoryFault) return 'Segmentation fault';
  if (error instanceof ExitSignal) return undefined;
  if (error instanceof ZigPanic) return `panic: ${error.text}`;
  if (error instanceof UnavailableOperation) return error.message;
  // Analysis reports these as compile errors; one that reaches the run is described the same way.
  if (error instanceof BranchQuotaExceeded || error instanceof CompileTimeCallDepthExceeded) return error.message;
  if (error instanceof OutOfMemory) return 'error: OutOfMemory';
  // Zig's guard page makes deep recursion crash, whose address differs on every run.
  if (error instanceof StackOverflow || isHostStackOverflow(error)) {
    return 'Segmentation fault';
  }
  throw error;
}
