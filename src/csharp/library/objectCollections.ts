/** The comparisons, equality, and element conversions that the non-generic collections of `System.Collections` share. */
import type { NativeCall } from '../natives';
import { defaultCompare, environmentOf, primitiveHash, valuesEqual } from '../objects';
import { type MethodSymbol, namedType, type Type } from '../types';
import { CsArray, CsObject, CsStruct, isString, plainString, type Value } from '../values';
import { LibraryEnumerator } from './iteration';
import { chargedElements, type Comparison, type Equality } from './nativesCollections';
import {
  callImplementation,
  evaluatorOf,
  fail,
  failNegative,
  failNull,
  libraryType,
  newArray,
  stepMeter,
  storeInArray,
} from './support';

export function objectType(call: NativeCall): Type {
  return libraryType(call, 'System.Object');
}

/** The members of a non-generic interface of `System.Collections`, which the program's own classes implement. */
function interfaceMember(call: NativeCall, face: string, name: string): MethodSymbol {
  return call.frame.runtime.library.typeNamed(face).methods.find((method) => method.name === name) as MethodSymbol;
}

/**
 * The comparison of an `IComparer`, or of `Comparer.Default` when it is null: strings by the current culture, and
 * other objects by the first one's `IComparable.CompareTo`, which throws for an object of another type, as .NET's
 * does for an `ArrayList` of both numbers and strings.
 */
export function objectComparison(call: NativeCall, comparer: Value): Comparison {
  const step = stepMeter(call);
  if (comparer !== undefined) {
    const compare = interfaceMember(call, 'System.Collections.IComparer', 'Compare');
    return (a, b) => {
      step();
      return callImplementation(call, compare, comparer, [a, b]) as number;
    };
  }
  const evaluator = evaluatorOf(call);
  const comparable = namedType(call.frame.runtime.library.typeNamed('System.IComparable'));
  const compareTo = interfaceMember(call, 'System.IComparable', 'CompareTo');
  return (a, b) => {
    step();
    if (a === b) return 0;
    if (a === undefined) return -1;
    if (b === undefined) return 1;
    if (isString(a) && isString(b)) return defaultCompare(evaluator, a, b, call.frame);
    if (evaluator.isInstanceOf(a, comparable)) return callImplementation(call, compareTo, a, [b]) as number;
    if (evaluator.isInstanceOf(b, comparable)) return -(callImplementation(call, compareTo, b, [a]) as number);
    return fail('System.ArgumentException', 'At least one object must implement IComparable.');
  };
}

/** The equality of an `IEqualityComparer`, or of `Object.Equals` and `GetHashCode` when it is null. */
export function objectEquality(call: NativeCall, comparer: Value): Equality {
  const step = stepMeter(call);
  if (comparer !== undefined) {
    const equals = interfaceMember(call, 'System.Collections.IEqualityComparer', 'Equals');
    const hash = interfaceMember(call, 'System.Collections.IEqualityComparer', 'GetHashCode');
    return {
      equals: (a, b) => {
        step();
        return callImplementation(call, equals, comparer, [a, b]) as boolean;
      },
      hash: (value) => {
        step();
        return callImplementation(call, hash, comparer, [value]) as number;
      },
    };
  }
  const evaluator = evaluatorOf(call);
  const library = call.frame.runtime.library;
  const getHashCode = (library.specials.get('object')?.methods ?? []).find(
    (method) => method.name === 'GetHashCode' && method.parameters.length === 0
  ) as MethodSymbol;
  return {
    equals: (a, b) => {
      step();
      return valuesEqual(evaluator, a, b, call.frame);
    },
    // The hash is the key's own GetHashCode, as a program calling it sees it, such as a char's `c | c << 16`.
    hash: (value) => {
      step();
      if (isString(value)) return primitiveHash(plainString(value)) ?? 0;
      const implementation = call.frame.runtime.dispatch(getHashCode, value);
      return evaluator.invoke(
        call.frame,
        implementation,
        value,
        [],
        undefined,
        environmentOf(evaluator, implementation, value)
      ) as number;
    },
  };
}

export function setNative(receiver: Value, state: unknown): Value {
  (receiver as CsObject).native = state;
  return undefined;
}

/** An `IEnumerator` over a collection's elements, which starts over on `Reset`. */
export function objectEnumerator(
  call: NativeCall,
  enumerate: () => Iterator<Value>,
  holds: Value[],
  outsideMessages: { before: string; after: string } = OUTSIDE_MESSAGES
): CsObject {
  const enumerator = new CsObject(libraryType(call, 'System.Linq.Internal.Enumerator', [objectType(call)]), []);
  const state = new LibraryEnumerator(enumerate(), holds, enumerate);
  state.outsideMessages = outsideMessages;
  enumerator.native = state;
  return enumerator;
}

/** What `Current` of a non-generic list's, queue's, or stack's enumerator throws outside its elements. */
const OUTSIDE_MESSAGES = {
  before: 'Enumeration has not started. Call MoveNext.',
  after: 'Enumeration already finished.',
};

/** What `Current` of the enumerator of a dictionary's keys or values throws outside them, in either place. */
export const DICTIONARY_OUTSIDE_MESSAGES = {
  before: 'Enumeration has either not started or has already finished.',
  after: 'Enumeration has either not started or has already finished.',
};

/**
 * The elements of an `ICollection` argument, which must not be null, as objects: the values of a typed collection,
 * such as an `int[]` or a `List<int>`, boxed by its element type.
 */
export function collectionElements(call: NativeCall, collection: Value, name: string): Value[] {
  if (collection === undefined) failNull(name);
  const evaluator = evaluatorOf(call);
  const elementType = elementTypeOf(collection);
  return chargedElements(call, collection).map((item) => {
    if (elementType) return evaluator.box(item, elementType);
    return item instanceof CsStruct ? evaluator.box(item, item.type) : item;
  });
}

/** The element type of an array or of a library collection that keeps it, such as a list or a set. */
function elementTypeOf(collection: Value): Type | undefined {
  if (collection instanceof CsArray) return collection.type.element;
  const native =
    collection instanceof CsObject ? (collection.native as { elementType?: unknown } | undefined) : undefined;
  return native?.elementType instanceof Object ? (native.elementType as Type) : undefined;
}

export function objectArray(call: NativeCall, items: Value[]): CsArray {
  return newArray(call, objectType(call), items);
}

/** `ICollection.CopyTo` of elements into an array from an index, checked as .NET's non-generic collections do. */
export function copyElements(call: NativeCall, items: Value[], array: Value, index: number): void {
  if (array === undefined) failNull('array');
  if (index < 0) failNegative(call, 'index', index);
  if ((array as CsArray).values.length - index < items.length)
    fail(
      'System.ArgumentException',
      'Offset and length were out of bounds for the array or count is greater than the number of elements from index to the end of the source collection.'
    );
  storeInArray(call, array as CsArray, index, items);
}
