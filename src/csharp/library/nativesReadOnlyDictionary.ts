/** The natives of `ReadOnlyDictionary<TKey, TValue>`, which reads the dictionary it wraps through its interfaces. */
import { defineNatives, type NativeCall, type NativeMethod } from '../natives';
import type { NativeState } from '../runtime';
import type { MethodSymbol, Type } from '../types';
import { CsObject, CsStruct, type Value } from '../values';
import { newHashState } from './nativesCollections';
import { setNative } from './objectCollections';
import { callImplementation, evaluatorOf, fail, failNull, libraryType, stateOf, typeArgument } from './support';

const READ_ONLY_MESSAGE = 'Collection is read-only.';

const READ_ONLY_DICTIONARY = 'System.Collections.ObjectModel.ReadOnlyDictionary`2';

/** A wrapper's view of the dictionary or the keys or values it wraps, which it reads through their interfaces. */
interface Wrapped extends NativeState {
  inner: Value;
}

function innerOf(receiver: Value): Value {
  return stateOf<Wrapped>(receiver).inner;
}

function wrapped(inner: Value): Wrapped {
  return { inner, references: () => [inner] };
}

/** Calls a member of a generic collection interface on the collection a wrapper wraps. */
function callThrough(
  call: NativeCall,
  face: string,
  arity: number,
  name: string,
  receiver: Value,
  args: Value[]
): Value {
  const symbol = call.frame.runtime.library.typeNamed(`System.Collections.Generic.${face}`, arity);
  const accessors = symbol.properties.flatMap((property) => [property.getter, property.setter]);
  const method = [...symbol.methods, ...accessors].find(
    (candidate) => candidate?.name === name && candidate.parameters.length === args.length
  ) as MethodSymbol;
  const result = callImplementation(call, method, innerOf(receiver), args);
  // An enumerator struct, such as a Dictionary's, reaches the program through an interface, so in a box.
  return result instanceof CsStruct ? evaluatorOf(call).box(result, result.type) : result;
}

function readOnlyDictionary(call: NativeCall, types: [Type, Type], inner: Value): CsObject {
  const result = new CsObject(libraryType(call, 'System.Collections.ObjectModel.ReadOnlyDictionary', types), []);
  result.native = wrapped(inner);
  return result;
}

const readOnly: NativeMethod = () => fail('System.NotSupportedException', READ_ONLY_MESSAGE);

function viewOf(call: NativeCall, receiver: Value, name: 'KeyCollection' | 'ValueCollection'): CsObject {
  const view = new CsObject(
    libraryType(call, `${READ_ONLY_DICTIONARY}+${name}`, [typeArgument(call, 0), typeArgument(call, 1)]),
    []
  );
  const member = name === 'KeyCollection' ? 'get_Keys' : 'get_Values';
  view.native = wrapped(callThrough(call, 'IDictionary', 2, member, receiver, []));
  return view;
}

defineNatives({
  [`${READ_ONLY_DICTIONARY}..ctor`]: (_call, receiver, [dictionary]) => {
    if (dictionary === undefined) failNull('dictionary');
    return setNative(receiver, wrapped(dictionary as Value));
  },
  'System.Collections.Generic.CollectionExtensions.AsReadOnly': (call, _receiver, [dictionary]) => {
    if (dictionary === undefined) failNull('dictionary');
    return readOnlyDictionary(call, call.typeArgs as [Type, Type], dictionary as Value);
  },
  [`${READ_ONLY_DICTIONARY}.get_Empty`]: (call) => {
    const types: [Type, Type] = [typeArgument(call, 0), typeArgument(call, 1)];
    const empty = new CsObject(libraryType(call, 'System.Collections.Generic.Dictionary', types), []);
    empty.native = newHashState(call, undefined, ...types);
    return readOnlyDictionary(call, types, empty);
  },
  [`${READ_ONLY_DICTIONARY}.get_Count`]: (call, receiver) =>
    callThrough(call, 'ICollection', 1, 'get_Count', receiver, []),
  [`${READ_ONLY_DICTIONARY}.get_IsReadOnly`]: () => true,
  [`${READ_ONLY_DICTIONARY}.get_Item`]: (call, receiver, [key]) =>
    callThrough(call, 'IDictionary', 2, 'get_Item', receiver, [key as Value]),
  [`${READ_ONLY_DICTIONARY}.get_Keys`]: (call, receiver) => viewOf(call, receiver, 'KeyCollection'),
  [`${READ_ONLY_DICTIONARY}.get_Values`]: (call, receiver) => viewOf(call, receiver, 'ValueCollection'),
  [`${READ_ONLY_DICTIONARY}.get_Dictionary`]: (_call, receiver) => innerOf(receiver),
  [`${READ_ONLY_DICTIONARY}.ContainsKey`]: (call, receiver, [key]) =>
    callThrough(call, 'IDictionary', 2, 'ContainsKey', receiver, [key as Value]),
  [`${READ_ONLY_DICTIONARY}.TryGetValue`]: (call, receiver, [key, value]) =>
    callThrough(call, 'IDictionary', 2, 'TryGetValue', receiver, [key as Value, value as Value]),
  [`${READ_ONLY_DICTIONARY}.GetEnumerator`]: (call, receiver) =>
    callThrough(call, 'IEnumerable', 1, 'GetEnumerator', receiver, []),
  [`${READ_ONLY_DICTIONARY}.Contains`]: (call, receiver, [pair]) =>
    callThrough(call, 'ICollection', 1, 'Contains', receiver, [pair as Value]),
  [`${READ_ONLY_DICTIONARY}.CopyTo`]: (call, receiver, [array, index]) =>
    callThrough(call, 'ICollection', 1, 'CopyTo', receiver, [array as Value, index as Value]),
  ...Object.fromEntries(
    ['set_Item', 'Add', 'Remove', 'Clear'].map((name) => [`${READ_ONLY_DICTIONARY}.${name}`, readOnly])
  ),
});

for (const name of ['KeyCollection', 'ValueCollection']) {
  const prefix = `${READ_ONLY_DICTIONARY}+${name}`;
  defineNatives({
    [`${prefix}.get_Count`]: (call, receiver) => callThrough(call, 'ICollection', 1, 'get_Count', receiver, []),
    [`${prefix}.get_IsReadOnly`]: () => true,
    [`${prefix}.Contains`]: (call, receiver, [item]) =>
      callThrough(call, 'ICollection', 1, 'Contains', receiver, [item as Value]),
    [`${prefix}.CopyTo`]: (call, receiver, [array, index]) =>
      callThrough(call, 'ICollection', 1, 'CopyTo', receiver, [array as Value, index as Value]),
    [`${prefix}.GetEnumerator`]: (call, receiver) => callThrough(call, 'IEnumerable', 1, 'GetEnumerator', receiver, []),
    ...Object.fromEntries(['Add', 'Remove', 'Clear'].map((member) => [`${prefix}.${member}`, readOnly])),
  });
}
