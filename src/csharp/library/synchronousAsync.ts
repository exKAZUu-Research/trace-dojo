import type { NativeMethod } from '../natives';
import { taskObject } from '../tasks';
import { type MethodSymbol, type NamedType, sameType, type Type } from '../types';
import { CsStruct, type Value } from '../values';
import { isCanceled, tokenSource } from './nativesCancellation';
import { callImplementation, evaluatorOf, libraryType } from './support';

/**
 * A library `…Async` method that does the work of its synchronous counterpart (the same name without `Async` and the
 * same parameters but a trailing CancellationToken) at once, as nothing in this grader waits for a device: its task,
 * or a ValueTask of it, completes with what that returns, faults with what it throws, or is canceled when the token
 * already is.
 */
export const synchronousAsync: NativeMethod = (call, receiver, args) => {
  const { method } = call;
  const returnType = method.returnType as NamedType;
  const isValueTask = returnType.symbol.fullName.startsWith('System.Threading.Tasks.ValueTask');
  const resultType = returnType.args[0];
  const state = call.frame.runtime.scheduler.newTask();
  const task = 'System.Threading.Tasks.Task';
  const object = taskObject(resultType ? libraryType(call, task, [resultType]) : libraryType(call, task), state);
  const tokenIndex = method.parameters.findIndex((parameter) => isCancellationToken(parameter.type));
  const parameterCount = tokenIndex === -1 ? method.parameters.length : tokenIndex;
  const source = tokenIndex === -1 ? undefined : tokenSource(args[tokenIndex] as Value);
  if (source && isCanceled(source)) state.cancel(source);
  else {
    const synchronous = synchronousCounterpart(method, parameterCount);
    try {
      state.complete(callImplementation(call, synchronous, receiver, args.slice(0, parameterCount)));
    } catch (error) {
      const thrown = evaluatorOf(call).asThrow(error);
      if (!thrown) throw error;
      state.fault([thrown]);
    }
  }
  return isValueTask ? new CsStruct(returnType, [object]) : object;
};

function isCancellationToken(type: Type): boolean {
  return type.kind === 'named' && type.symbol.fullName === 'System.Threading.CancellationToken';
}

/** The method of the same name without `Async` that takes an `…Async` method's first parameters. */
function synchronousCounterpart(method: MethodSymbol, parameterCount: number): MethodSymbol {
  const parameters = method.parameters.slice(0, parameterCount);
  const synchronous = method.owner.methods.find(
    (candidate) =>
      candidate.name === method.name.slice(0, -'Async'.length) &&
      candidate.isStatic === method.isStatic &&
      candidate.parameters.length === parameterCount &&
      candidate.parameters.every((parameter, index) => sameType(parameter.type, parameters[index].type))
  );
  if (!synchronous) throw new Error(`${method.owner.fullName}.${method.name} has no synchronous counterpart`);
  return synchronous;
}
