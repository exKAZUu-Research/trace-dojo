// oxlint-disable unicorn/prefer-code-point -- C# characters are UTF-16 code units, which code points would merge.
import type { NativeCall } from '../natives';
import { PendingException } from '../numeric';
import type { NativeState, Resolved } from '../runtime';
import { type MethodSymbol, type NamedType, namedType, substitute, substitutionOf, type Type } from '../types';
import { copyValue, CsArray, CsObject, CsStruct, isString, stringText, type Value } from '../values';
import { evaluatorOf, fail, failNull, parameterFace } from './support';

/** The state of a library collection, which natives enumerate without calling the program back. */
export interface EnumerableState extends NativeState {
  enumerate(): Iterable<Value>;
  /** The elements and how a trace shows them, as an array or as an object keyed by its keys. */
  display?(): { kind: 'array' | 'object'; items: [string, Value, Type][] };
}

export function isEnumerableState(native: unknown): native is EnumerableState {
  return native instanceof Object && typeof (native as EnumerableState).enumerate === 'function';
}

export const collectionModified = (): PendingException =>
  new PendingException(
    'System.InvalidOperationException',
    'Collection was modified; enumeration operation may not execute.'
  );

/** The wording of the enumerators of SortedSet, SortedDictionary, SortedList, LinkedList, and Stack. */
export const collectionModifiedAfterStart = (): PendingException =>
  new PendingException(
    'System.InvalidOperationException',
    'Collection was modified after the enumerator was instantiated.'
  );

/**
 * Enumerates any `IEnumerable`: arrays, strings, and library collections directly, and the program's own enumerables
 * through `GetEnumerator`, `MoveNext`, and `Current`, as `foreach` does. Every 16 elements cost an operation, since a
 * library sequence such as `Enumerable.Range` yields its elements without running the program.
 */
export function* iterate(call: NativeCall, value: Value, parameterName = 'source', face?: NamedType): Generator<Value> {
  let count = 0;
  for (const element of elementsOf(call, value, parameterName, face)) {
    if (++count % ELEMENTS_PER_OPERATION === 0) call.frame.runtime.spend();
    // An element leaves its collection's storage as a copy, as reading a struct does in .NET.
    yield copyValue(element);
  }
}

const ELEMENTS_PER_OPERATION = 16;

function* elementsOf(
  call: NativeCall,
  value: Value,
  parameterName: string,
  face: NamedType | undefined
): Generator<Value> {
  if (value === undefined) failNull(parameterName);
  if (value instanceof CsArray) {
    yield* value.values;
    return;
  }
  if (isString(value)) {
    const text = stringText(value);
    for (let index = 0; index < text.length; index++) yield text.charCodeAt(index);
    return;
  }
  if ((value instanceof CsObject || value instanceof CsStruct) && isEnumerableState(value.native)) {
    yield* value.native.enumerate();
    return;
  }
  yield* enumerateThroughInterface(call, value, parameterName, face);
}

// code-gauge-allow functionNcss -- One case per kind of syntax or value that the function handles.
function* enumerateThroughInterface(
  call: NativeCall,
  value: Value,
  parameterName: string,
  given: NamedType | undefined
): Generator<Value> {
  const evaluator = evaluatorOf(call);
  const runtime = evaluator.runtime;
  const library = runtime.library;
  const generic = library.typeNamed('System.Collections.Generic.IEnumerable', 1);
  const nonGeneric = library.typeNamed('System.Collections.IEnumerable');
  const getEnumerator = (generic.methods.find((method) => method.name === 'GetEnumerator') ??
    nonGeneric.methods.find((method) => method.name === 'GetEnumerator')) as MethodSymbol;
  // The parameter's `IEnumerable<T>` picks among the constructions a type implements several times, as a cast does.
  const face = given ?? parameterFace(call, parameterName, generic);
  let resolved = runtime.resolve(getEnumerator, value, undefined, face);
  if (resolved.implementation === getEnumerator)
    resolved = runtime.resolve(
      nonGeneric.methods.find((method) => method.name === 'GetEnumerator') as MethodSymbol,
      value
    );
  if (resolved.implementation.isAbstract) fail('System.InvalidCastException', 'Specified cast is not valid.');
  const enumerator = evaluator.invoke(call.frame, resolved.implementation, value, [], undefined, resolved.environment);
  if (enumerator === undefined)
    fail('System.NullReferenceException', 'Object reference not set to an instance of an object.');
  if (
    (enumerator instanceof CsObject || enumerator instanceof CsStruct) &&
    enumerator.native &&
    typeof (enumerator.native as LibraryEnumerator).next === 'function'
  ) {
    yield* (enumerator.native as LibraryEnumerator).remaining();
    return;
  }
  const enumeratorInterface = library.typeNamed('System.Collections.IEnumerator');
  const moveNext = enumeratorInterface.methods.find((method) => method.name === 'MoveNext') as MethodSymbol;
  const genericEnumerator = library.typeNamed('System.Collections.Generic.IEnumerator', 1);
  const current = (genericEnumerator.properties.find((property) => property.name === 'Current')?.getter ??
    enumeratorInterface.properties.find((property) => property.name === 'Current')?.getter) as MethodSymbol;
  call.frame.temporaries.push(enumerator);
  try {
    const moveNextResolved = runtime.resolve(moveNext, enumerator);
    // The enumerator of the enumerated `IEnumerable<T>` is an `IEnumerator<T>` of its element type.
    const enumeratorFace = face && namedType(genericEnumerator, face.args);
    let currentResolved = runtime.resolve(current, enumerator, undefined, enumeratorFace);
    if (currentResolved.implementation === current)
      currentResolved = runtime.resolve(
        enumeratorInterface.properties.find((property) => property.name === 'Current')?.getter as MethodSymbol,
        enumerator
      );
    const step = (resolved: Resolved): Value =>
      evaluator.invoke(call.frame, resolved.implementation, enumerator, [], undefined, resolved.environment);
    for (;;) {
      if (!(step(moveNextResolved) as boolean)) return;
      yield step(currentResolved);
    }
  } finally {
    call.frame.temporaries.pop();
    disposeEnumerator(call, enumerator);
  }
}

/** Disposes an enumerator that implements IDisposable, as the `foreach` that a LINQ method runs in .NET does. */
function disposeEnumerator(call: NativeCall, enumerator: Value): void {
  const evaluator = evaluatorOf(call);
  if (evaluator.runtime.isExiting) return;
  const disposable = evaluator.runtime.library.typeNamed('System.IDisposable');
  if (!evaluator.isInstanceOf(enumerator, namedType(disposable))) return;
  const dispose = disposable.methods.find((method) => method.name === 'Dispose') as MethodSymbol;
  const { implementation, environment } = evaluator.runtime.resolve(dispose, enumerator);
  evaluator.invoke(call.frame, implementation, enumerator, [], undefined, environment);
}

/** An enumerator of a library collection or a LINQ query, which keeps the iteration of its source. */
export class LibraryEnumerator implements NativeState {
  current: Value = undefined;
  private state: 'before' | 'running' | 'after' = 'before';

  constructor(
    private iterator: Iterator<Value>,
    private readonly holds: Value[] = [],
    private readonly restart?: () => Iterator<Value>
  ) {}

  /** `IEnumerator.Reset`: a collection's enumerator starts over, which a LINQ query's cannot. */
  reset(): void {
    if (!this.restart) fail('System.NotSupportedException', 'Specified method is not supported.');
    this.iterator = this.restart();
    this.state = 'before';
    this.current = undefined;
  }

  next(): boolean {
    if (this.state === 'after') return false;
    const result = this.iterator.next();
    if (result.done) {
      this.state = 'after';
      this.current = undefined;
      return false;
    }
    this.state = 'running';
    this.current = result.value;
    return true;
  }

  /** The current element, which .NET's library enumerators return as the default before starting and after ending. */
  currentValue(call: NativeCall): Value {
    if (this.state === 'running') return this.current;
    const type = call.owner ? substitute(call.method.returnType, substitutionOf(call.owner)) : call.method.returnType;
    return evaluatorOf(call).defaultOf(call.frame.resolve(type));
  }

  /** The elements left, after which, or once the caller stops early, the enumerator is disposed. */
  *remaining(): Generator<Value> {
    try {
      while (this.next()) yield this.current;
    } finally {
      this.dispose();
    }
  }

  /**
   * `Dispose`: ends the enumeration, which leaves the iteration it keeps, so that an enumerator of a program's iterator
   * that a query reads runs its finally blocks, as .NET's disposes it.
   */
  dispose(): void {
    if (this.state === 'after') return;
    this.state = 'after';
    this.current = undefined;
    this.iterator.return?.();
  }

  references(): Value[] {
    return [this.current, ...this.holds];
  }
}
