// oxlint-disable unicorn/no-null -- PHP's null is a value of the language, which JavaScript's null represents.
import { executeCompiled, type ProgramExecution, type ProgramRun, programRunOf } from '../interpreter/interpreter';
import { type ExecutionBudget, isHostStackOverflow } from '../interpreter/limits';
import type { ProgramInput } from '../interpreter/programIo';
import { bootstrap } from './bootstrap';
import { dec } from './bytes';
import { callValue, consumeInvokedResult } from './callables';
import {
  asInternal,
  type CallRecord,
  HostStackExhaustion,
  invoke,
  recordHostStackExhaustion,
  resetCallStack,
} from './calls';
import {
  E_DEPRECATED,
  E_ERROR,
  E_WARNING,
  emitError,
  readThrowableSlot,
  recordFatalError,
  throwableLocation,
} from './errors';
import { throwableText, traceText } from './exceptions';
import { releaseDropped, releaseGlobalObject } from './garbage';
import { holderCounts } from './holderCounts';
import { endAllBuffers } from './outputControl';
import { type ParsedProgram, parsePhp } from './parse';
import { ExitSignal, FatalError, type Frame, PhpThrow, Runtime, SCRIPT_PATH, withRuntime } from './runtime';
import { mayDestruct, runStatements } from './statements';
import { UnsupportedFeatureError } from './unsupported';
import { PhpArray, PhpObject } from './values';

import './library';

export function executePhpProgram(source: string, input?: ProgramInput, budget?: ExecutionBudget): ProgramExecution {
  return executeCompiled(
    () => parsePhp(source),
    (parsed) => runProgram(new Runtime(input, budget), parsed)
  );
}

/**
 * Runs a program to its end, to `exit`, or to an error that ends it, then shuts down as PHP does.
 *
 * @param onEnd Called when the program ends, while the global frame still holds its variables.
 */
export function runProgram(runtime: Runtime, parsed: ParsedProgram, onEnd?: (frame: Frame) => void): ProgramRun {
  return withRuntime(runtime, () => {
    resetCallStack();
    bootstrap();
    // PHP's CLI passes the script's path as the only command-line argument.
    runtime.globalRef('argv').v = PhpArray.list([SCRIPT_PATH]);
    runtime.globalRef('argc').v = 1n;
    runtime.program = parsed.program;
    runtime.notices = parsed.notices;
    let uncaughtException: string | undefined;
    try {
      uncaughtException = guard(runtime, () => {
        for (const notice of parsed.parseNotices)
          emitError(notice.level === 'Deprecated' ? E_DEPRECATED : E_WARNING, notice.message, notice.row);
        runStatements(parsed.program, parsed.conversionError);
      });
      onEnd?.(runtime.globalFrame);
      runtime.world.recordFinalTurtles();
      uncaughtException = shutDownRequest(runtime) ?? uncaughtException;
    } finally {
      runtime.flush();
    }
    const stdoutBytes = runtime.stdoutBytes;
    return {
      ...programRunOf(runtime, uncaughtException, runtime.world.finalTurtleTraces()),
      ...(stdoutBytes === undefined ? {} : { stdoutBytes }),
    };
  });
}

/** Runs code, reporting an exception or fatal error that escapes it as PHP does and returning its description. */
function guard(runtime: Runtime, run: () => void): string | undefined {
  try {
    run();
    return undefined;
  } catch (error) {
    return report(runtime, error).failure;
  }
}

type ReportOutcome = { kind: 'handled' | 'exit'; failure?: never } | { kind: 'failure'; failure: string };

/** The runs that rejected an unsupported feature, wherever it was raised (including in an exception handler). */
const rejectedRuns = new WeakSet<Runtime>();

// code-gauge-allow functionCognitiveComplexity -- Dispatches uncaught outcomes before runtime shutdown.
function report(runtime: Runtime, error: unknown, inShutdown = false): ReportOutcome {
  if (error instanceof ExitSignal) {
    if (inShutdown) runtime.shuttingDown = true;
    return { kind: 'exit' };
  }
  if (error instanceof UnsupportedFeatureError) {
    restoreStack(runtime);
    rejectedRuns.add(runtime);
    return { kind: 'failure', failure: error.message };
  }
  if (error instanceof PhpThrow) {
    restoreStack(runtime);
    return invokeExceptionHandler(runtime, error.object, inShutdown);
  }
  if (error instanceof HostStackExhaustion || isHostStackOverflow(error)) {
    const exhaustion = error instanceof HostStackExhaustion ? error : recordHostStackExhaustion(runtime);
    const trace = traceText(exhaustion.record ? [exhaustion.record] : []);
    restoreStack(runtime);
    const message = `Fatal error: ${exhaustion.message} in ${SCRIPT_PATH} on line ${(exhaustion.row ?? 0) + 1}\nStack trace:\n${trace}`;
    return displayUncaught(runtime, `\n${message}\n`) ?? { kind: 'failure', failure: dec(message) };
  }
  if (error instanceof FatalError) {
    const records = error.calls as CallRecord[];
    const trace = traceText(error.exhausted ? records.slice(0, 1) : records);
    restoreStack(runtime);
    const file = error.row < 0 ? 'Unknown' : SCRIPT_PATH;
    const message = `Fatal error: ${error.message ? `${error.message} in ${file} on line ${error.row + 1}${error.withTrace ? `\nStack trace:\n${trace}` : ''}` : ''}`;
    if (error.message) {
      const rejected = displayUncaught(runtime, `\n${message}\n`);
      if (rejected) return rejected;
    }
    return { kind: 'failure', failure: dec(message) };
  }
  throw error;
}

/**
 * Prints the message of an error that ends the program through any active output buffers. When a chunked handler fails
 * while displaying it, drains the remaining buffers raw and prints directly so reporting cannot re-enter that handler.
 */
function displayUncaught(runtime: Runtime, text: string): ReportOutcome | undefined {
  try {
    runtime.displayError(text);
    return undefined;
  } catch (error) {
    restoreStack(runtime);
    if (error instanceof UnsupportedFeatureError) {
      rejectedRuns.add(runtime);
      return { kind: 'failure', failure: error.message };
    }
    if (error instanceof PhpThrow || error instanceof ExitSignal) return undefined;
    if (error instanceof FatalError || error instanceof HostStackExhaustion || isHostStackOverflow(error)) {
      const hadText = runtime.outputBuffers.some((buffer) => buffer.data.endsWith(text));
      drainOutputBuffers(runtime);
      if (!hadText) runtime.displayError(text, false);
      return undefined;
    }
    throw error;
  }
}

function invokeExceptionHandler(runtime: Runtime, object: PhpObject, inShutdown: boolean): ReportOutcome {
  const handler = runtime.exceptionHandler;
  if (handler === null || handler === undefined) {
    const uncaught = printUncaught(runtime, object);
    const interrupted = releaseUncaught(runtime, object);
    return interrupted?.kind === 'failure' ? interrupted : uncaught;
  }
  runtime.replacedExceptionHandlers.push(handler);
  runtime.exceptionHandler = undefined;
  try {
    // PHP calls the handler after the program's code has unwound, from no line of it.
    asInternal(() => callValue(handler, [{ v: object }], undefined));
  } catch (error) {
    const holdIndex = runtime.held.length;
    runtime.held.push(object);
    const nested = report(runtime, error, inShutdown);
    if (nested.kind !== 'handled') return nested;
    runtime.held.splice(holdIndex, 1);
  }
  // PHP releases the handled exception before restoring the handler.
  const interrupted = releaseUncaught(runtime, object);
  if (interrupted) return interrupted;
  if (runtime.exceptionHandler === undefined)
    runtime.exceptionHandler = runtime.replacedExceptionHandlers.pop() ?? null;
  return { kind: 'handled' };
}

function releaseUncaught(runtime: Runtime, object: PhpObject): ReportOutcome | undefined {
  if (runtime.thrown === object) runtime.thrown = undefined;
  try {
    // A destructor's exception here is a fatal error in PHP, which ends the release; shutdown frees what remains.
    runtime.withNativeReleaseMode('shutdown', () => runtime.release([object], false, true));
    return undefined;
  } catch (error) {
    return report(runtime, error);
  }
}

function restoreStack(runtime: Runtime): void {
  runtime.frames.length = 1;
  runtime.depth = 0;
  resetCallStack();
}

function printUncaught(runtime: Runtime, object: PhpObject): ReportOutcome {
  for (;;) {
    try {
      const text = throwableText(object);
      const message = `Fatal error: Uncaught ${text}\n  thrown in ${throwableLocation(object)}`;
      recordFatalError(`Uncaught ${text}\n  thrown`, Number(readThrowableSlot(object, 'line') ?? 1n) - 1);
      if ((runtime.errorReporting & E_ERROR) !== 0n) {
        const rejected = displayUncaught(runtime, `\n${message}\n`);
        if (rejected) return rejected;
      }
      return { kind: 'failure', failure: dec(message) };
    } catch (error) {
      if (!(error instanceof PhpThrow)) return report(runtime, error);
      runtime.spend();
      object = error.object;
    }
  }
}

/**
 * Ends the run as PHP's request shutdown does: shutdown functions, destructors, then closing the output buffers. A
 * rejection of an unsupported feature ends the run without running further learner callbacks, draining any buffered
 * output raw.
 */
function shutDownRequest(runtime: Runtime): string | undefined {
  const shutdownFailure = rejectedRuns.has(runtime) ? undefined : callShutdownFunctions(runtime);
  if (rejectedRuns.has(runtime)) {
    drainOutputBuffers(runtime);
    return shutdownFailure;
  }
  const failure = shutdown(runtime) ?? shutdownFailure;
  try {
    const handlerException = endAllBuffers(runtime);
    return failure ?? (handlerException && dec(`Uncaught ${throwableText(handlerException.object)}`));
  } catch (error) {
    return failure ?? report(runtime, error, true).failure;
  }
}

function drainOutputBuffers(runtime: Runtime): void {
  for (const buffer of runtime.outputBuffers.splice(0)) runtime.echo(buffer.data, false);
}

/**
 * Calls the functions `register_shutdown_function` registered, including those they register, until one exits or ends
 * with an error.
 */
function callShutdownFunctions(runtime: Runtime): string | undefined {
  const functions = runtime.shutdownFunctions;
  for (let index = 0; index < functions.length; index++) {
    const { callback, args } = functions[index];
    try {
      asInternal(() =>
        consumeInvokedResult(
          () =>
            callValue(
              callback,
              args.map((v) => ({ v })),
              undefined
            ),
          () => {}
        )
      );
    } catch (error) {
      restoreStack(runtime);
      const outcome = report(runtime, error);
      if (outcome.kind !== 'handled') return outcome.failure;
    }
  }
  return undefined;
}

/** Releases file-scope statics, symbol-table objects, then the remaining object handles. */
function shutdown(runtime: Runtime): string | undefined {
  if (runtime.shuttingDown || runtime.exhausted) return undefined;
  runtime.frames.length = 1;
  const staticFailure = guard(runtime, () => releaseMainStatics(runtime));
  if (runtime.shuttingDown || runtime.exhausted) return staticFailure;
  let objectFailure: string | undefined;
  const outerFailure = guard(runtime, () =>
    runtime.withNativeReleaseMode('shutdown', () => {
      objectFailure = shutdownObjects(runtime);
    })
  );
  return outerFailure ?? objectFailure ?? staticFailure;
}

function shutdownObjects(runtime: Runtime): string | undefined {
  runtime.releasingGlobalsAtShutdown = true;
  let globalStep: { stop: boolean; failure?: string };
  try {
    globalStep = destroyGlobals(runtime);
  } finally {
    runtime.releasingGlobalsAtShutdown = false;
  }
  if (globalStep.stop) return globalStep.failure;
  for (const object of runtime.objectsInShutdownOrder()) {
    if (object.destructed) continue;
    const native = object.internal as { destructAtShutdown?: () => void } | undefined;
    if (native?.destructAtShutdown) {
      const step = guardShutdownStep(runtime, () => native.destructAtShutdown?.());
      if (step.stop) return step.failure;
    }
    const destructor = object.cls.findMethod('__destruct');
    object.destructed = true;
    if (!destructor) continue;
    runtime.destructibles--;
    if (!mayDestruct(destructor, object)) continue;
    const step = guardShutdownStep(runtime, () =>
      asInternal(() =>
        invoke(
          {
            fn: destructor.fn,
            thisObj: object,
            scope: destructor.scope,
            staticClass: object.cls,
            method: destructor,
          },
          [],
          undefined
        )
      )
    );
    if (step.stop) return step.failure;
  }
  runtime.shuttingDown = true;
  return undefined;
}

function guardShutdownStep(runtime: Runtime, run: () => void): { stop: boolean; failure?: string } {
  try {
    run();
    return { stop: runtime.shuttingDown || runtime.exhausted };
  } catch (error) {
    const { failure } = report(runtime, error, true);
    return { stop: failure !== undefined || runtime.shuttingDown || runtime.exhausted, failure };
  }
}

function releaseMainStatics(runtime: Runtime): void {
  const statics = [...runtime.globalStatics.values()];
  runtime.globalStatics.clear();
  for (const ref of statics) ref.rc--;
  releaseDropped(runtime, statics, true, 'shutdown');
}

function destroyGlobals(runtime: Runtime): { stop: boolean; failure?: string } {
  if (runtime.destructibles === 0) return { stop: false };
  const order = globalOrder(runtime);
  const state: { counts?: ReturnType<typeof holderCounts> } = {};
  for (;;) {
    let removed = false;
    for (const name of order) {
      const outcome = destroyGlobalEntry(runtime, name, state);
      if (outcome.stop) return outcome;
      if (outcome.removed) removed = true;
    }
    if (!removed) return { stop: false };
  }
}

function destroyGlobalEntry(
  runtime: Runtime,
  name: string,
  state: { counts?: ReturnType<typeof holderCounts> }
): { stop: boolean; failure?: string; removed: boolean } {
  runtime.spend();
  const ref = runtime.globalFrame.vars.get(name);
  if (!ref) return { stop: false, removed: false };
  const value = ref.v;
  // A variable that became a reference stays one, which this pass skips even when nothing else holds it.
  if (!(value instanceof PhpObject) || ref.isRef) return { stop: false, removed: false };
  state.counts ??= holderCounts(runtime);
  if (state.counts.get(value) !== 1) return { stop: false, removed: false };
  runtime.globalFrame.vars.delete(name);
  ref.rc--;
  let fastRemoved = false;
  const step = guardShutdownStep(runtime, () => {
    fastRemoved = releaseGlobalObject(runtime, value);
  });
  if (step.stop) return { ...step, removed: true };
  if (fastRemoved) state.counts.delete(value);
  else state.counts = undefined;
  return { stop: false, removed: true };
}

/** The global variables in the order PHP's symbol table holds them: the program's variables in order of appearance. */
function globalOrder(runtime: Runtime): string[] {
  const order = new Set(runtime.compiledNames(runtime.globalFrame));
  for (const name of runtime.globalFrame.vars.keys()) {
    runtime.spend();
    order.add(name);
  }
  return [...order].toReversed();
}
