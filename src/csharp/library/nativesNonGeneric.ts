import { defineNatives, type NativeCall, type NativeMethod } from '../natives';
import { PendingException } from '../numeric';
import { type MethodSymbol, namedType, type Type } from '../types';
import { type CsArray, CsObject, type Value } from '../values';
import { collectionModifiedAfterStart, iterate, LibraryEnumerator } from './iteration';
import {
  binarySearch,
  comparerNameOf,
  type Comparison,
  comparisonOf,
  guardedComparison,
  listNatives,
  listOf,
  ListState,
  sequenceNatives,
  sequenceOf,
  SequenceState,
  sortChecked,
} from './nativesCollections';
import { typeOf } from './nativesCore';
import { introSort } from './sort';
import {
  bufferedElements,
  copyToArray,
  evaluatorOf,
  fail,
  failNegative,
  failNull,
  failOutOfRange,
  libraryType,
  newArray,
  setNative,
  stepMeter,
  storeInArray,
} from './support';

const ARRAY_LIST = 'System.Collections.ArrayList';
const GENERIC_LIST = 'System.Collections.Generic.List`1';
const OBJECT_ENUMERATOR = 'System.Linq.Internal.ObjectEnumerator';

/** An enumerator of a non-generic collection, whose `Current` throws outside the elements. */
export class ObjectEnumerator extends LibraryEnumerator {
  private position: 'before' | 'on' | 'after' = 'before';

  override next(): boolean {
    const hasNext = super.next();
    this.position = hasNext ? 'on' : 'after';
    return hasNext;
  }

  override reset(): void {
    super.reset();
    this.position = 'before';
  }

  element(messages = POSITION_MESSAGES): Value {
    if (this.position === 'on') return this.current;
    return fail('System.InvalidOperationException', messages[this.position]);
  }
}

const POSITION_MESSAGES = {
  before: 'Enumeration has not started. Call MoveNext.',
  after: 'Enumeration already finished.',
};

export function objectEnumerator(
  call: NativeCall,
  receiver: Value,
  enumerate: () => Iterator<Value>,
  typeName = OBJECT_ENUMERATOR
): CsObject {
  const enumerator = new CsObject(libraryType(call, typeName), []);
  enumerator.native = new ObjectEnumerator(enumerate(), [receiver], enumerate);
  return enumerator;
}

export function objectEnumeratorNatives(typeName: string): Record<string, NativeMethod> {
  return {
    [`${typeName}.MoveNext`]: (_call, receiver) => stateOf(receiver).next(),
    [`${typeName}.Reset`]: (_call, receiver) => stateOf(receiver).reset() as undefined,
    [`${typeName}.get_Current`]: (_call, receiver) => stateOf(receiver).element(),
  };
}

function stateOf(receiver: Value): ObjectEnumerator {
  return (receiver as CsObject).native as ObjectEnumerator;
}

export function objectType(call: NativeCall): Type {
  return libraryType(call, 'System.Object');
}

/** The comparison of a non-generic `IComparer`, or the default one of null. */
function objectComparison(call: NativeCall, comparer: Value): Comparison {
  if (comparer === undefined || (comparer instanceof CsObject && typeof comparer.native === 'function'))
    return comparisonOf(call, comparer);
  const evaluator = evaluatorOf(call);
  const face = call.frame.runtime.library.typeNamed('System.Collections.IComparer');
  const { implementation, environment } = call.frame.runtime.resolve(
    face.methods.find((method) => method.name === 'Compare') as MethodSymbol,
    comparer
  );
  const step = stepMeter(call);
  return (a, b) => {
    step();
    return evaluator.invoke(call.frame, implementation, comparer, [a, b], undefined, environment) as number;
  };
}

/** A `List<T>` native run on an ArrayList, which keeps the same state as a `List<object>`. */
function asObjectList(member: string): NativeMethod {
  const native = listNatives[`${GENERIC_LIST}.${member}`];
  return (call, receiver, args) => native(objectListCall(call), receiver, args);
}

function objectListCall(call: NativeCall): NativeCall {
  const list = call.frame.runtime.library.typeNamed('System.Collections.Generic.List', 1);
  return { ...call, owner: namedType(list, [objectType(call)]) };
}

/** The elements of a collection argument as objects, a value type's boxed. */
export function boxedElements(call: NativeCall, source: Value, paramName: string): Value[] {
  if (source === undefined) failNull(paramName);
  // Every other enumerable gives its elements through `IEnumerator.Current`, which boxes them.
  return bufferedElements(call, boxedOnesOf(call, source));
}

function* boxedOnesOf(call: NativeCall, source: Value): Generator<Value> {
  const evaluator = evaluatorOf(call);
  const type = elementTypeOf(source);
  for (const item of iterate(call, source)) yield type ? evaluator.box(item, type) : item;
}

/** The element type of an array or a library collection, whose storage keeps a value type's elements unboxed. */
function elementTypeOf(source: Value): Type | undefined {
  const type = (source as CsArray | CsObject).type;
  if (type.kind === 'array') return type.element;
  return ((source as CsObject).native as { elementType?: Type } | undefined)?.elementType ?? type.args.at(-1);
}

function insertAll(call: NativeCall, receiver: Value, index: number, source: Value): undefined {
  const list = listOf(receiver);
  const added = boxedElements(call, source, 'c');
  if (index < 0 || index > list.items.length) failInsertion(call);
  list.ensureCapacity(list.items.length + added.length);
  const tail = list.items.splice(index);
  for (const item of [...added, ...tail]) list.items.push(item);
  list.version++;
  return undefined;
}

function failInsertion(call: NativeCall, paramName = 'index'): never {
  return failOutOfRange(
    call,
    paramName,
    'Index was out of range. Must be non-negative and less than or equal to the size of the collection.'
  );
}

const sortRange: NativeMethod = (call, receiver, args) => {
  const list = listOf(receiver);
  const [start, length] = args.length === 3 ? checkedRange(call, receiver, args) : [0, list.items.length];
  const comparer = (args.length === 3 ? args[2] : args[0]) as Value;
  const compare = guardedComparison(call, objectComparison(call, comparer));
  sortChecked(call, comparerNameOf(call, comparer), () => introSort(list.items, start, length, compare));
  list.version++;
  return;
};

/** The index and the count of a range of an ArrayList, checked in .NET's order. */
function checkedRange(call: NativeCall, receiver: Value, args: unknown[]): [number, number] {
  const [index, count] = args as [number, number];
  if (index < 0) failNegative(call, 'index', index);
  if (count < 0) failNegative(call, 'count', count);
  if (listOf(receiver).items.length - index < count) failRange();
  return [index, count];
}

function failRange(): never {
  return fail(
    'System.ArgumentException',
    'Offset and length were out of bounds for the array or count is greater than the number of elements from index to the end of the source collection.'
  );
}

const ranged =
  (member: string): NativeMethod =>
  (call, receiver, args) => {
    checkedRange(call, receiver, args);
    return asObjectList(member)(call, receiver, args);
  };

defineNatives({
  // The library's collections implement it alike, whatever their elements.
  'System.Collections.ICollection.CopyTo': (call, receiver, [array, index]) => {
    copyToArray(call, boxedElements(call, receiver, 'source'), array as Value, index as number);
    return;
  },
  [`${ARRAY_LIST}..ctor()`]: (call, receiver) => setNative(receiver, new ListState([], objectType(call))),
  [`${ARRAY_LIST}..ctor(int)`]: (call, receiver, [capacity]) => {
    if ((capacity as number) < 0) failOutOfRange(call, 'capacity', "'capacity' must be non-negative.");
    const list = new ListState([], objectType(call));
    list.capacity = capacity as number;
    return setNative(receiver, list);
  },
  [`${ARRAY_LIST}..ctor(ICollection)`]: (call, receiver, [source]) => {
    const list = new ListState(boxedElements(call, source as Value, 'c'), objectType(call));
    list.capacity = list.items.length;
    return setNative(receiver, list);
  },
  ...Object.fromEntries(
    [
      'get_Count',
      'get_Capacity',
      'set_Capacity',
      'get_Item',
      'set_Item',
      'Clear',
      'Contains',
      'RemoveAt',
      'Reverse()',
      'ToArray',
    ].map((member) => [`${ARRAY_LIST}.${member}`, asObjectList(member)])
  ),
  [`${ARRAY_LIST}.CopyTo(Array)`]: asObjectList('CopyTo'),
  [`${ARRAY_LIST}.CopyTo(Array, int)`]: asObjectList('CopyTo'),
  [`${ARRAY_LIST}.CopyTo(int, Array, int, int)`]: asObjectList('CopyTo(int, T[], int, int)'),
  [`${ARRAY_LIST}.LastIndexOf`]: asObjectList('LastIndexOf(T)'),
  [`${ARRAY_LIST}.RemoveRange`]: ranged('RemoveRange'),
  [`${ARRAY_LIST}.Reverse(int, int)`]: ranged('Reverse(int, int)'),
  [`${ARRAY_LIST}.get_IsFixedSize`]: () => false,
  [`${ARRAY_LIST}.get_IsReadOnly`]: () => false,
  [`${ARRAY_LIST}.Add`]: (call, receiver, args) => {
    asObjectList('Add')(call, receiver, args);
    return listOf(receiver).items.length - 1;
  },
  [`${ARRAY_LIST}.AddRange`]: (call, receiver, [source]) =>
    insertAll(call, receiver, listOf(receiver).items.length, source as Value),
  [`${ARRAY_LIST}.InsertRange`]: (call, receiver, [index, source]) =>
    insertAll(call, receiver, index as number, source as Value),
  [`${ARRAY_LIST}.Insert`]: (call, receiver, args) => {
    if ((args[0] as number) < 0 || (args[0] as number) > listOf(receiver).items.length) failInsertion(call);
    return asObjectList('Insert')(call, receiver, args);
  },
  [`${ARRAY_LIST}.IndexOf`]: (call, receiver, args) => {
    const start = (args[1] as number | undefined) ?? 0;
    if (start < 0 || start > listOf(receiver).items.length) failInsertion(call, 'startIndex');
    return asObjectList('IndexOf')(call, receiver, args);
  },
  [`${ARRAY_LIST}.Remove`]: (call, receiver, args) => {
    asObjectList('Remove')(call, receiver, args);
    return;
  },
  [`${ARRAY_LIST}.BinarySearch`]: (call, receiver, [value, comparer]) =>
    binarySearch(listOf(receiver).items, value as Value, objectComparison(call, comparer as Value)),
  [`${ARRAY_LIST}.Sort`]: sortRange,
  [`${ARRAY_LIST}.Clone`]: (call, receiver) => {
    const source = listOf(receiver);
    const items = bufferedElements(call, source.items);
    const clone = new CsObject((receiver as CsObject).type, []);
    const list = new ListState(items, source.elementType);
    list.capacity = items.length;
    clone.native = list;
    return clone;
  },
  [`${ARRAY_LIST}.ToArray(Type)`]: (call, receiver, [type]) => {
    if (type === undefined) failNull('type');
    const element = typeOf(type as Value) as Type;
    const { items } = listOf(receiver);
    const array = newArray(
      call,
      element,
      items.map(() => evaluatorOf(call).defaultOf(element))
    );
    try {
      storeInArray(call, array, 0, items, objectType(call));
    } catch (error) {
      if (!(error instanceof PendingException)) throw error;
      fail(
        'System.InvalidCastException',
        'At least one element in the source array could not be cast down to the destination array type.'
      );
    }
    return array;
  },
  [`${ARRAY_LIST}.TrimToSize`]: (_call, receiver) => {
    const list = listOf(receiver);
    list.capacity = list.items.length || 4;
    list.version++;
    return;
  },
  [`${ARRAY_LIST}.GetEnumerator`]: (call, receiver) =>
    objectEnumerator(call, receiver, () => listOf(receiver).enumerate()),
  ...objectEnumeratorNatives(OBJECT_ENUMERATOR),
});

for (const name of ['Queue', 'Stack'] as const) {
  const prefix = `System.Collections.${name}`;
  const isStack = name === 'Stack';
  const newState = (call: NativeCall, items: Value[]): SequenceState =>
    new SequenceState(items, isStack, objectType(call), collectionModifiedAfterStart);
  defineNatives({
    ...sequenceNatives(prefix, name),
    [`${prefix}..ctor()`]: (call, receiver) => setNative(receiver, newState(call, [])),
    [`${prefix}..ctor(int)`]: (call, receiver, [capacity]) => {
      if ((capacity as number) < 0) failNegative(call, isStack ? 'initialCapacity' : 'capacity', capacity as number);
      return setNative(receiver, newState(call, []));
    },
    [`${prefix}..ctor(ICollection)`]: (call, receiver, [source]) =>
      setNative(receiver, newState(call, boxedElements(call, source as Value, 'col'))),
    [`${prefix}.Clone`]: (call, receiver) => {
      const source = sequenceOf(receiver);
      const clone = new CsObject((receiver as CsObject).type, []);
      clone.native = newState(call, bufferedElements(call, source.items.slice(source.head)));
      return clone;
    },
    [`${prefix}.CopyTo`]: (call, receiver, [array, index]) => {
      const target = array as CsArray | undefined;
      if (target && (index as number) >= 0 && target.values.length - (index as number) < sequenceOf(receiver).count)
        failRange();
      copyToArray(call, [...sequenceOf(receiver).enumerate()], target, index as number);
      return;
    },
    [`${prefix}.GetEnumerator`]: (call, receiver) =>
      objectEnumerator(call, receiver, () => sequenceOf(receiver).enumerate()),
  });
}
