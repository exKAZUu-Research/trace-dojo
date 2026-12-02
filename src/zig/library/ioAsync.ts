import type { Expression, Span } from '../ast';
import { NATIVE_FN_TYPE, runtime, type SemaApi, type TExpr } from '../semaBase';
import { errorSetOf, errorUnionOf, pointerTo, type StructType, type Type, typeName, USIZE, VOID } from '../types';
import { unavailableMessage } from '../unavailable';
import { type Pointer, ZStruct } from '../values';
import { IO_TYPE, receiverMethod } from './files';
import { addMembers, compileArgs, expectArgs, fnMember, type Member, nativeStruct, receiverAddress } from './native';

export const CANCELABLE = errorSetOf(['Canceled']);
export const CONCURRENT_ERROR = errorSetOf(['ConcurrencyUnavailable']);

// Asynchronous calls --------------------------------------------------------------------------------------------------

const futures = new WeakMap<Type, StructType>();

/** `std.Io.Future(T)`, which holds the result of a call that `io.async` ran to its end when it started. */
export function futureType(result: Type): StructType {
  let future = futures.get(result);
  if (future) return future;
  future = nativeStruct(`Io.Future(${typeName(result)})`, {}, [{ name: 'result', type: result, hasDefault: false }]);
  const self = future;
  const take = (name: string): (() => Member) =>
    receiverMethod(
      `Future.${name}`,
      pointerTo(self, false),
      (sema, call) => receiverAddress(sema, call, self),
      () => [IO_TYPE()],
      result,
      (_, target) => ((target as Pointer).load() as ZStruct).slots[0]
    );
  addMembers(future, { await: take('await'), cancel: take('cancel') });
  futures.set(result, future);
  return future;
}

/**
 * The call `@call(.auto, function, args)`, which `io.async` and the like run to its end when they start, so that
 * what runs asynchronously runs in the order it starts.
 */
function startedCall(sema: SemaApi, functionArg: Expression, argsArg: Expression, span: Span): TExpr {
  const callback = sema.compile(functionArg);
  const { type } = callback;
  if (type.kind === 'noreturn') return callback;
  if (type.kind !== 'fn') return sema.error(functionArg, '非同期処理には、関数の値を渡してください。');
  if (type.genericParams?.some((parameter) => parameter === undefined))
    return sema.error(functionArg, 'anytype の引数を持つ関数は、非同期処理に渡せません。');
  if (type === NATIVE_FN_TYPE || type.genericParams)
    return sema.error(functionArg, unavailableMessage('io:callbackSignature'));
  const tupleType = sema.tupleType(
    type.params.map((parameter, index) => ({ name: String(index), type: parameter, hasDefault: false }))
  );
  const tuple = sema.compileValueOperand(argsArg, tupleType);
  if (tuple.type.kind === 'noreturn') return sema.completeWithTerminalOperand(span, [callback], tuple);
  const at = { row: span.row, col: span.col, endRow: span.endRow };
  return sema.compile({
    kind: 'builtinCall',
    ...at,
    name: '@call',
    args: [
      { kind: 'enumLiteral', ...at, name: 'auto' },
      { ...functionArg, kind: 'compiled', expression: callback },
      { ...argsArg, kind: 'compiled', expression: tuple },
    ],
  });
}

/** `io.async(function, args)` and `io.concurrent(function, args)`, or `std.Io.async(io, function, args)` and the like. */
export function asyncMember(name: 'async' | 'concurrent'): () => Member {
  return fnMember(`Io.${name}`, (sema, call) => {
    const args = expectArgs(sema, call, call.receiver ? 2 : 3, name);
    const [functionArg, argsArg] = args.slice(-2);
    const io = call.receiver ?? compileArgs(sema, [args[0]], [IO_TYPE()])[0];
    const result = startedCall(sema, functionArg, argsArg, call.span);
    const future = futureType(result.type);
    const evaluateIo = io.eval;
    const evaluate = result.eval;
    const type = name === 'async' ? future : errorUnionOf(CONCURRENT_ERROR, future);
    return runtime(
      type,
      (frame) => {
        evaluateIo?.(frame);
        return new ZStruct([evaluate(frame)]);
      },
      call.span
    );
  });
}

/** What a group's task returns: only `error.Canceled`, which the group drops, may fail it. */
const GROUP_TASK_RESULT = errorUnionOf(CANCELABLE, VOID);

/** `std.Io.Group`, whose tasks `async` runs to their end when they start. */
export const GROUP: StructType = nativeStruct('Io.Group', {}, [{ name: 'state', type: USIZE, hasDefault: false }]);

addMembers(GROUP, {
  init: () => ({ type: GROUP, value: new ZStruct([0n]) }),
  async: groupStart('async'),
  concurrent: groupStart('concurrent'),
  await: groupFinish('await', GROUP_TASK_RESULT),
  cancel: groupFinish('cancel', VOID),
});

function groupStart(name: 'async' | 'concurrent'): () => Member {
  return fnMember(`Group.${name}`, (sema, call) => {
    const args = expectArgs(sema, call, call.receiver ? 3 : 4, name);
    const pointer = call.receiver
      ? receiverAddress(sema, call, GROUP)
      : compileArgs(sema, [args[0]], [pointerTo(GROUP, false)])[0];
    const [ioArg, functionArg, argsArg] = args.slice(-3);
    const [io] = compileArgs(sema, [ioArg], [IO_TYPE()]);
    const result = startedCall(sema, functionArg, argsArg, call.span);
    const evaluators = [pointer, io, result].map((arg) => arg.eval);
    const type = name === 'async' ? VOID : errorUnionOf(CONCURRENT_ERROR, VOID);
    sema.coerce(result, GROUP_TASK_RESULT, call.span);
    return runtime(
      type,
      (frame) => {
        for (const evaluate of evaluators) evaluate(frame);
        return;
      },
      call.span
    );
  });
}

function groupFinish(name: string, result: Type): () => Member {
  return receiverMethod(
    `Group.${name}`,
    pointerTo(GROUP, false),
    (sema, call) => receiverAddress(sema, call, GROUP),
    () => [IO_TYPE()],
    result,
    () => {}
  );
}
