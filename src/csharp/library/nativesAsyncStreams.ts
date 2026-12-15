import type { IteratorState } from '../iterators';
import { defineNatives, type NativeCall } from '../natives';
import { taskObject } from '../tasks';
import { type MethodSymbol, type NamedType, type Type } from '../types';
import { Cell, CsObject, CsStruct, type Value } from '../values';
import { disposeSource, isCanceled, linkedSource, tokenOf, tokenSource } from './nativesCancellation';
import { valueTaskObject } from './nativesTasks';
import { callImplementation, evaluatorOf, failNull, libraryType, nullReference } from './support';

/**
 * `ConfigureAwait` and `WithCancellation` of async streams, whose `await foreach` passes the token to the stream's
 * `GetAsyncEnumerator`. Continuations run on the one thread either way, so the captured context changes nothing.
 */

const CONFIGURED = 'System.Runtime.CompilerServices.ConfiguredCancelableAsyncEnumerable';
const CONFIGURED_TASK = 'System.Runtime.CompilerServices.ConfiguredTaskAwaitable';

/** Calls an interface's method or property getter on a value, as the implementation its runtime type has. */
function callInterface(
  call: NativeCall,
  face: string,
  arity: number,
  member: string,
  receiver: Value,
  args: Value[]
): Value {
  if (receiver === undefined) nullReference();
  const symbol = evaluatorOf(call).runtime.library.typeNamed(face, arity);
  const method = (symbol.methods.find((candidate) => candidate.name === member) ??
    symbol.properties.find((property) => property.name === member)?.getter) as MethodSymbol;
  return callImplementation(call, method, receiver, args);
}

function elementTypeOf(receiver: Value): Type {
  return ((receiver as CsStruct).type as NamedType).args[0];
}

function configured(call: NativeCall, elementType: Type, source: Value, token: Value): CsStruct {
  return new CsStruct(libraryType(call, CONFIGURED, [elementType]), [source, token]);
}

/** A ValueTask's task, awaited through ConfiguredTaskAwaitable as this library's `ValueTask.ConfigureAwait` does. */
function configuredTask(call: NativeCall, valueTask: Value, resultType?: Type): CsStruct {
  return new CsStruct(libraryType(call, CONFIGURED_TASK, resultType ? [resultType] : []), [
    valueTaskObject(call, valueTask),
  ]);
}

defineNatives({
  'System.Threading.Tasks.TaskAsyncEnumerableExtensions.ConfigureAwait(IAsyncEnumerable<T>, bool)': (
    call,
    _receiver,
    [source]
  ) => {
    if (source === undefined) failNull('source');
    return configured(call, call.typeArgs[0], source as Value, tokenOf(call, undefined));
  },
  'System.Threading.Tasks.TaskAsyncEnumerableExtensions.WithCancellation': (call, _receiver, [source, token]) => {
    if (source === undefined) failNull('source');
    return configured(call, call.typeArgs[0], source as Value, token as Value);
  },
  'System.Threading.Tasks.TaskAsyncEnumerableExtensions.ConfigureAwait(IAsyncDisposable, bool)': (
    call,
    _receiver,
    [source]
  ) => {
    if (source === undefined) failNull('source');
    return new CsStruct(libraryType(call, 'System.Runtime.CompilerServices.ConfiguredAsyncDisposable'), [
      source as Value,
    ]);
  },
  [`${CONFIGURED}\`1.ConfigureAwait`]: (call, receiver) => {
    const [source, token] = (receiver as CsStruct).fields;
    return configured(call, elementTypeOf(receiver), source, token);
  },
  [`${CONFIGURED}\`1.WithCancellation`]: (call, receiver, [token]) =>
    configured(call, elementTypeOf(receiver), (receiver as CsStruct).fields[0], token as Value),
  [`${CONFIGURED}\`1.GetAsyncEnumerator`]: (call, receiver) => {
    const [source, token] = (receiver as CsStruct).fields;
    const enumerator = callInterface(
      call,
      'System.Collections.Generic.IAsyncEnumerable',
      1,
      'GetAsyncEnumerator',
      source,
      [token]
    );
    return new CsStruct(libraryType(call, `${CONFIGURED}\`1+Enumerator`, [elementTypeOf(receiver)]), [enumerator]);
  },
  [`${CONFIGURED}\`1+Enumerator.get_Current`]: (call, receiver) =>
    callInterface(
      call,
      'System.Collections.Generic.IAsyncEnumerator',
      1,
      'Current',
      (receiver as CsStruct).fields[0],
      []
    ),
  [`${CONFIGURED}\`1+Enumerator.MoveNextAsync`]: (call, receiver) =>
    configuredTask(
      call,
      callInterface(
        call,
        'System.Collections.Generic.IAsyncEnumerator',
        1,
        'MoveNextAsync',
        (receiver as CsStruct).fields[0],
        []
      ),
      libraryType(call, 'System.Boolean')
    ),
  [`${CONFIGURED}\`1+Enumerator.DisposeAsync`]: (call, receiver) =>
    configuredTask(
      call,
      callInterface(call, 'System.IAsyncDisposable', 0, 'DisposeAsync', (receiver as CsStruct).fields[0], [])
    ),
  'System.Runtime.CompilerServices.ConfiguredAsyncDisposable.DisposeAsync': (call, receiver) => {
    const valueTask = callInterface(
      call,
      'System.IAsyncDisposable',
      0,
      'DisposeAsync',
      (receiver as CsStruct).fields[0],
      []
    );
    // `await using` calls the IAsyncDisposable implementation, which returns the ValueTask itself.
    return call.method.explicitInterface ? valueTask : configuredTask(call, valueTask);
  },
});

/**
 * Gives an async iterator's `[EnumeratorCancellation]` parameter the token of `GetAsyncEnumerator`, as the compiler's
 * enumerators do: the given token when the call passed none or the same, else one that either cancels.
 */
export function passEnumeratorToken(call: NativeCall, state: IteratorState, token: Value): void {
  const given = tokenSource(token);
  if (given === undefined) return;
  const index = state.method.parameters.findIndex((parameter) => parameter.isEnumeratorCancellation);
  if (index === -1) return;
  const local = state.method.locals[index];
  const slot = state.frame.slots[local.slot];
  const own = tokenSource((slot instanceof Cell ? slot.value : slot) as Value);
  if (own === given) return;
  const source = own === undefined ? given : linkedSource(call, [tokenOf(call, own), token]);
  // The compiler's enumerator disposes the source it links when the iterator ends.
  if (source !== given) state.release = () => disposeSource(source);
  const value = tokenOf(call, source as CsObject);
  if (slot instanceof Cell) slot.value = value;
  else state.frame.slots[local.slot] = value;
}

const LIST_ASYNC = 'System.Linq.Internal.ListAsyncEnumerable';

/** A ListAsyncEnumerable: how each enumeration gets its values, and the token that cancels it. */
class ListAsyncStream {
  constructor(
    readonly read: () => Iterable<Value>,
    readonly token: CsObject | undefined
  ) {}

  references(): readonly Value[] {
    return [];
  }
}

/**
 * The position of a ListAsyncEnumerable's enumerator in its values, read one ahead so that it knows a move reaches
 * the end, and the tokens that cancel reading them: the stream's own, and the one of its `GetAsyncEnumerator` call.
 */
class ListAsyncEnumerator {
  current: Value = undefined;
  hasStarted = false;
  private ahead: IteratorResult<Value> | undefined;

  constructor(
    private readonly values: Iterator<Value>,
    readonly tokens: readonly (CsObject | undefined)[]
  ) {}

  peek(): IteratorResult<Value> {
    this.ahead ??= this.values.next();
    return this.ahead;
  }

  advance(): boolean {
    const next = this.peek();
    this.hasStarted = true;
    this.current = next.done ? undefined : next.value;
    if (!next.done) this.ahead = undefined;
    return !next.done;
  }

  references(): readonly Value[] {
    return this.ahead && !this.ahead.done ? [this.current, this.ahead.value] : [this.current];
  }
}

/** An async stream whose enumerations each get their values from `read`, as `File.ReadLinesAsync` returns. */
export function listAsyncEnumerable(
  call: NativeCall,
  elementType: Type,
  read: () => Iterable<Value>,
  token: Value
): CsObject {
  const stream = new CsObject(libraryType(call, LIST_ASYNC, [elementType]), []);
  stream.native = new ListAsyncStream(read, tokenSource(token));
  return stream;
}

function enumeratorOf(receiver: Value): ListAsyncEnumerator {
  return (receiver as CsObject).native as ListAsyncEnumerator;
}

/**
 * A ValueTask that is already done with a result, or without one when the type has no argument, or canceled by a
 * canceled token's source.
 */
function doneValueTask(call: NativeCall, result: Value, resultType?: Type, canceledBy?: CsObject): CsStruct {
  const state = call.frame.runtime.scheduler.newTask();
  if (canceledBy) state.cancel(canceledBy);
  else state.complete(result);
  const task = resultType
    ? libraryType(call, 'System.Threading.Tasks.Task', [resultType])
    : libraryType(call, 'System.Threading.Tasks.Task');
  const valueTask = resultType
    ? libraryType(call, 'System.Threading.Tasks.ValueTask', [resultType])
    : libraryType(call, 'System.Threading.Tasks.ValueTask');
  return new CsStruct(valueTask, [taskObject(task, state)]);
}

defineNatives({
  [`${LIST_ASYNC}\`1.GetAsyncEnumerator`]: (_call, receiver, [token]) => {
    const stream = receiver as CsObject;
    const { read, token: own } = stream.native as ListAsyncStream;
    const enumerator = new CsObject(stream.type, []);
    enumerator.native = new ListAsyncEnumerator(read()[Symbol.iterator](), [own, tokenSource(token as Value)]);
    return enumerator;
  },
  [`${LIST_ASYNC}\`1.get_Current`]: (_call, receiver) => enumeratorOf(receiver).current,
  [`${LIST_ASYNC}\`1.MoveNextAsync`]: (call, receiver) => {
    const state = enumeratorOf(receiver);
    // .NET's reader looks at the tokens when it reads the file: at the start and at its end, the lines between coming
    // from what it has read.
    const isReading = !state.hasStarted || state.peek().done === true;
    const canceled = isReading ? state.tokens.find(isCanceled) : undefined;
    const hasNext = canceled ? false : state.advance();
    return doneValueTask(call, hasNext, libraryType(call, 'System.Boolean'), canceled);
  },
  [`${LIST_ASYNC}\`1.DisposeAsync`]: (call) => doneValueTask(call, undefined),
});
