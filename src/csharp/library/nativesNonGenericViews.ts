/**
 * The explicit members of the non-generic `IList` and `IDictionary` that .NET's arrays, generic dictionaries, and
 * object-model collections implement, run by their own members once a value is of the type they hold.
 */
import { definedNative, defineNatives, type NativeCall, type NativeMethod } from '../natives';
import { isValueType, nullableUnderlying, type Type } from '../types';
import { copyValue, type CsArray, CsBox, type Value } from '../values';
import { elementOfObject } from './nativesCollections';
import { evaluatorOf, fail, failNull, typeArgument, unsupportedCall } from './support';

const ARRAY = 'System.Array';
const FIXED_SIZE_MESSAGE = 'Collection was of a fixed size.';

defineNatives({
  ...arrayAsList(),
  ...dictionaryAsObjects('System.Collections.Generic.Dictionary`2', 'Remove(TKey)'),
  ...dictionaryAsObjects('System.Collections.Generic.SortedDictionary`2', 'Remove'),
  ...dictionaryAsObjects('System.Collections.Generic.SortedList`2', 'Remove'),
  ...listAsObjects('System.Collections.ObjectModel.Collection`1'),
  [`System.Collections.ObjectModel.ReadOnlyCollection\`1.get_IsFixedSize`]: () => true,
  ...listLookups('System.Collections.ObjectModel.ReadOnlyCollection`1'),
});

/** An array's `IList` members: its elements by index, found as `Array.IndexOf` finds them, and no change of size. */
function arrayAsList(): Record<string, NativeMethod> {
  return {
    [`${ARRAY}.get_Item(int)`]: (_call, receiver, [index]) => {
      const array = singleDimensional(receiver);
      return asObject(array.type.element, array.values[checkedIndex(array, index as number)]);
    },
    [`${ARRAY}.set_Item(int, object?)`]: (call, receiver, [index, given]) => {
      const array = singleDimensional(receiver);
      const position = checkedIndex(array, index as number);
      const element = array.type.element;
      const evaluator = evaluatorOf(call);
      const value = given as Value;
      // As `Array.SetValue` does, null stores the element type's default, and a value of another type throws.
      if (value === undefined) array.values[position] = evaluator.defaultOf(element);
      else if (evaluator.isInstanceOf(value, element))
        array.values[position] = isValueType(element) ? evaluator.unbox(value, element) : value;
      else fail('System.InvalidCastException', 'Object cannot be stored in an array of this type.');
      return;
    },
    [`${ARRAY}.Add(object?)`]: fixedSize,
    [`${ARRAY}.Insert(int, object?)`]: fixedSize,
    [`${ARRAY}.Remove(object?)`]: fixedSize,
    [`${ARRAY}.RemoveAt(int)`]: fixedSize,
    [`${ARRAY}.Clear()`]: (call, receiver) => {
      const array = receiver as CsArray;
      const evaluator = evaluatorOf(call);
      for (const index of array.values.keys()) array.values[index] = evaluator.defaultOf(array.type.element);
      return;
    },
    [`${ARRAY}.Contains(object?)`]: (call, receiver, [value]) =>
      (definedNative(`${ARRAY}.IndexOf(Array, object?)`)(call, undefined, [receiver, value]) as number) >= 0,
    [`${ARRAY}.IndexOf(object?)`]: (call, receiver, [value]) =>
      definedNative(`${ARRAY}.IndexOf(Array, object?)`)(call, undefined, [receiver, value]),
  };
}

function fixedSize(): never {
  fail('System.NotSupportedException', FIXED_SIZE_MESSAGE);
}

function singleDimensional(receiver: Value): CsArray {
  const array = receiver as CsArray;
  if (array.type.rank !== 1)
    fail('System.ArgumentException', 'Only single dimensional arrays are supported for the requested action.');
  return array;
}

function checkedIndex(array: CsArray, index: number): number {
  if (index < 0 || index >= array.values.length)
    fail('System.IndexOutOfRangeException', 'Index was outside the bounds of the array.');
  return index;
}

/**
 * A generic dictionary's `IDictionary` members, run by its generic ones: a key or value of another type than the
 * dictionary's is not found, or is rejected when stored, as .NET's are. Its keys, values, and entries as non-generic
 * collections are unavailable.
 */
function dictionaryAsObjects(prefix: string, removeKey: string): Record<string, NativeMethod> {
  const generic = (name: string): NativeMethod => definedNative(`${prefix}.${name}`);
  return {
    [`${prefix}.get_Item(object)`]: (call, receiver, [key]) => {
      const found = foundKey(call, key as Value);
      if (found === NOT_FOUND || !generic('ContainsKey')(call, receiver, [found])) return;
      return asObject(typeArgument(call, 1), generic('get_Item')(call, receiver, [found]));
    },
    [`${prefix}.set_Item(object, object?)`]: (call, receiver, [key, value]) =>
      generic('set_Item')(call, receiver, storedEntry(call, key as Value, value as Value)),
    [`${prefix}.Add(object, object?)`]: (call, receiver, [key, value]) =>
      generic('Add')(call, receiver, storedEntry(call, key as Value, value as Value)),
    [`${prefix}.Contains(object)`]: (call, receiver, [key]) => {
      const found = foundKey(call, key as Value);
      return found !== NOT_FOUND && generic('ContainsKey')(call, receiver, [found]);
    },
    [`${prefix}.Remove(object)`]: (call, receiver, [key]) => {
      const found = foundKey(call, key as Value);
      if (found !== NOT_FOUND) generic(removeKey)(call, receiver, [found]);
      return;
    },
    [`${prefix}.get_IsFixedSize`]: () => false,
    [`${prefix}.get_Keys()`]: unlessIDictionary(`${prefix}.get_Keys`, 'Keys'),
    [`${prefix}.get_Values()`]: unlessIDictionary(`${prefix}.get_Values`, 'Values'),
    [`${prefix}.GetEnumerator()`]: unlessIDictionary(`${prefix}.GetEnumerator`, 'GetEnumerator'),
  };
}

/** A key and a value as a dictionary stores them, which throws for a null key or either of another type. */
function storedEntry(call: NativeCall, key: Value, value: Value): Value[] {
  if (key === undefined) failNull('key');
  return [
    elementOfObject(call, key, typeArgument(call, 0), 'key'),
    elementOfObject(call, value, typeArgument(call, 1)),
  ];
}

/**
 * A dictionary's own member, registered under its name alone, or its explicit `IDictionary` member of the same name and
 * parameters, which the signature key finds first for both: the explicit one is unavailable.
 */
function unlessIDictionary(ownKey: string, what: string): NativeMethod {
  return (call, receiver, args) =>
    call.method.explicitInterface
      ? unsupportedCall(call, `IDictionary としての ${what}`)
      : definedNative(ownKey)(call, receiver, args);
}

const NOT_FOUND = Symbol('not found');

/** A key as its dictionary holds it, or NOT_FOUND for one of another type, which a null key throws for. */
function foundKey(call: NativeCall, key: Value): Value | typeof NOT_FOUND {
  if (key === undefined) failNull('key');
  const keyType = typeArgument(call, 0);
  const evaluator = evaluatorOf(call);
  if (!evaluator.isInstanceOf(key, keyType)) return NOT_FOUND;
  return isValueType(keyType) ? evaluator.unbox(key, keyType) : key;
}

/** A writable list's `IList` members, run by its generic ones once a value is of its element type. */
function listAsObjects(prefix: string): Record<string, NativeMethod> {
  const generic = (name: string): NativeMethod => definedNative(`${prefix}.${name}`);
  return {
    ...listLookups(prefix),
    [`${prefix}.set_Item(int, object?)`]: (call, receiver, [index, value]) =>
      generic('set_Item')(call, receiver, [index as Value, elementOfObject(call, value as Value, typeArgument(call))]),
    [`${prefix}.Add(object?)`]: (call, receiver, [value]) => {
      generic('Add')(call, receiver, [elementOfObject(call, value as Value, typeArgument(call), 'item')]);
      return (generic('get_Count')(call, receiver, []) as number) - 1;
    },
    [`${prefix}.Insert(int, object?)`]: (call, receiver, [index, value]) =>
      generic('Insert')(call, receiver, [
        index as Value,
        elementOfObject(call, value as Value, typeArgument(call), 'item'),
      ]),
    [`${prefix}.Remove(object?)`]: (call, receiver, [value]) => {
      const found = foundElement(call, value as Value);
      if (found !== NOT_FOUND) generic('Remove')(call, receiver, [found]);
      return;
    },
    [`${prefix}.get_IsFixedSize`]: () => false,
  };
}

/** A list's `IList` members that look for a value, which one of another type than its elements' is not. */
function listLookups(prefix: string): Record<string, NativeMethod> {
  const indexOf: NativeMethod = (call, receiver, [value]) => {
    const found = foundElement(call, value as Value);
    return found === NOT_FOUND ? -1 : definedNative(`${prefix}.IndexOf`)(call, receiver, [found]);
  };
  return {
    [`${prefix}.IndexOf(object?)`]: indexOf,
    [`${prefix}.Contains(object?)`]: (call, receiver, args) => (indexOf(call, receiver, args) as number) >= 0,
  };
}

/** An element as its list holds it, or NOT_FOUND for a value of another type, as .NET's `IsCompatibleObject` tells. */
function foundElement(call: NativeCall, value: Value): Value | typeof NOT_FOUND {
  const elementType = typeArgument(call);
  const evaluator = evaluatorOf(call);
  if (value === undefined) return isValueType(elementType) && !nullableUnderlying(elementType) ? NOT_FOUND : undefined;
  if (!evaluator.isInstanceOf(value, elementType)) return NOT_FOUND;
  return isValueType(elementType) ? evaluator.unbox(value, elementType) : value;
}

/** A value of a type as `object`, which boxes a value type's. */
function asObject(type: Type, value: Value): Value {
  if (value === undefined || !isValueType(type)) return value;
  return new CsBox(nullableUnderlying(type) ?? type, copyValue(value));
}
