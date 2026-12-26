import { arrayConversionTarget, convertible } from '../assignability';
import { conversion } from '../conversions';
import { equalityOf, mapKeyOf } from '../equality';
import { addressOf, Printer } from '../fmt';
import { utf8Decode, utf8Encode } from '../literals';
import { addBlockingMethod, addMethod, currentRuntime, fn, namedType, opaqueType } from '../native';
import type { Suspending } from '../runtime';
import { plainPanic } from '../runtimeErrors';
import {
  ANY,
  type ArrayType,
  BASIC,
  type FuncType,
  funcType,
  integerBits,
  type InterfaceMethod,
  isExported,
  isInterface,
  type MapType,
  pointerTo,
  sliceOf,
  type SliceType,
  type Type,
  underlying,
} from '../types';
import {
  Cell,
  Channel,
  type Complex,
  copyValue,
  GoArray,
  GoFunc,
  GoMap,
  GoStruct,
  Pointer,
  Slice,
  type Value,
} from '../values';
import { bitsOf } from './reflection';
import {
  exportedMethods,
  fitsFloat,
  kindNameOf,
  kindValue,
  numMethod,
  REFLECT_KIND,
  REFLECT_TYPE,
  REFLECT_VALUE,
  reflectedZero,
  reflectType,
  setMethodFunction,
  structFieldsOf,
  typeOfReflectType,
  typeText,
  unsupportedFields,
  valueErrorPanic,
} from './reflectTypes';
import {
  BOOL,
  BYTES,
  FLOAT64,
  INT,
  receiverStruct,
  resumeFunction,
  sliceOfValues,
  sliceValues,
  spendFor,
  STRING,
  stringPanic,
} from './support';
import {
  assignableTo,
  elem as elementOf,
  fieldByName,
  indexOf,
  lengthOf,
  mapIndex,
  methodByName,
  type RV,
  rvString,
  toGoValue,
} from './templateReflect';

/**
 * A `reflect.Value`: `undefined` is the zero Value. `readOnly` tells that an unexported field gave the value, which
 * neither Interface nor Set accepts; exported fields promoted through an unexported `embedded` one are not read-only.
 */
export interface ReflectValue extends RV {
  readonly readOnly?: 'field' | 'embedded';
}

export const MAP_ITER = opaqueType(namedType('reflect', 'MapIter', { kind: 'struct', fields: [] }));
const VALUE_SLICE = sliceOf(REFLECT_VALUE);
const INT64 = BASIC.int64;
const UINT64 = BASIC.uint64;

export function wrapValue(value: ReflectValue | undefined): GoStruct {
  return new GoStruct([], { value, roots: () => [value?.value, value?.addr] });
}

/** What a `reflect.Value` holds now, which a later write to its variable changes. */
export function unwrapValue(struct: Value): ReflectValue | undefined {
  const value = (struct as GoStruct).native?.value as ReflectValue | undefined;
  return value?.addr ? { ...value, value: value.addr.load() } : value;
}

Printer.reflected = (struct) => {
  const value = unwrapValue(struct);
  return value && { type: value.type, value: value.value, canInterface: value.readOnly === undefined };
};

setMethodFunction((type, method: InterfaceMethod) => {
  const functionType = funcType([type, ...method.type.params], method.type.results, method.type.variadic);
  const call = ([receiver, ...args]: Value[]): Value | Value[] =>
    ((methodByName({ type, value: receiver }, method.name) as RV).value as GoFunc).call(args);
  return { type: functionType, value: wrapValue({ type: functionType, value: new GoFunc(call) }) };
});

// Checks ----------------------------------------------------------------------------------------------------------------

/** The value of a method that applies only to some kinds. */
function expectKind(value: ReflectValue | undefined, method: string, kinds: RegExp): ReflectValue {
  const kind = value ? kindNameOf(value.type) : 'Invalid';
  if (!value || !kinds.test(kind)) valueErrorPanic(method, kind);
  return value;
}

function expectAssignable(value: ReflectValue | undefined, method: string): Pointer {
  const { addr } = expectExported(value, method);
  if (!addr) stringPanic(`reflect: reflect.Value.${method} using unaddressable value`);
  return addr;
}

function expectExported(value: ReflectValue | undefined, method: string): ReflectValue {
  if (!value) valueErrorPanic(method, 'Invalid');
  if (value.readOnly) stringPanic(`reflect: reflect.Value.${method} using value obtained using unexported field`);
  return value;
}

/** The value for a variable of type `to`, as `Value.assignTo` gives it. */
export function assignedTo(value: ReflectValue, to: Type, context: string): Value {
  if (!assignableTo(value.type, to)) {
    stringPanic(`${context}: value of type ${typeText(value.type)} is not assignable to type ${typeText(to)}`);
  }
  return toGoValue(value, to);
}

// Reading ---------------------------------------------------------------------------------------------------------------

function fieldAt(value: ReflectValue, index: number, method: string): ReflectValue {
  expectKind(value, method, /^Struct$/);
  const fields = structFieldsOf(value.type);
  if (index < 0 || index >= fields.length) stringPanic('reflect: Field index out of range');
  const field = fields[index];
  const struct = value.value as GoStruct;
  let readOnly: ReflectValue['readOnly'] = value.readOnly === 'field' ? 'field' : undefined;
  if (!isExported(field.name)) readOnly = field.embedded ? 'embedded' : 'field';
  if (struct.native?.fieldValues) return { type: field.type, value: struct.native.fieldValues()[index], readOnly };
  if (struct.native && field.name !== 'C') unsupportedFields(value.type);
  return {
    type: field.type,
    value: struct.fields[index],
    addr: value.addr && new Pointer(struct.fields, index),
    readOnly,
  };
}

function fieldAlong(value: ReflectValue, index: number[], method: string): ReflectValue {
  let current = value;
  for (const [position, at] of index.entries()) {
    if (position > 0 && kindNameOf(current.type) === 'Pointer') {
      const next = elementValue(current);
      if (!next) stringPanic('reflect: indirection through nil pointer to embedded struct');
      current = next;
    }
    current = fieldAt(current, at, method);
  }
  return current;
}

/** `Value.Elem`, which keeps an unexported field's value read-only. */
export function elementValue(value: ReflectValue): ReflectValue | undefined {
  const found = elementOf(value);
  return found && { ...found, readOnly: value.readOnly };
}

function interfaceOf(value: ReflectValue | undefined): Value {
  if (!value) valueErrorPanic('Interface', 'Invalid');
  if (value.readOnly) {
    stringPanic('reflect.Value.Interface: cannot return value obtained from unexported field or method');
  }
  return toGoValue(value, ANY);
}

function isZero(value: ReflectValue): boolean {
  const raw = value.value;
  if (typeof raw === 'number') return Object.is(raw, 0);
  if (raw instanceof GoArray || raw instanceof GoStruct) {
    return componentsOf(value).every((component) => isZero(component));
  }
  if (typeof raw === 'object' && 're' in raw) return Object.is(raw.re, 0) && Object.is(raw.im, 0);
  return raw === undefined || raw === 0n || raw === '' || raw === false;
}

/** The elements of an array or a slice, or the fields of a struct. */
export function componentsOf(value: ReflectValue): ReflectValue[] {
  if (value.value instanceof GoStruct) {
    return structFieldsOf(value.type).map((_, index) => fieldAt(value, index, 'Field'));
  }
  spendFor(lengthOf(value));
  return Array.from({ length: lengthOf(value) }, (_, index) => indexOf(value, index));
}

function lengthOfValue(value: ReflectValue): number {
  if (value.value instanceof Channel) return value.value.buffer.length;
  const target = underlying(value.type);
  if (target.kind === 'pointer') {
    const array = underlying(target.element);
    if (array.kind !== 'array') stringPanic('reflect: call of reflect.Value.Len on ptr to non-array Value');
    return array.length;
  }
  return lengthOf(value);
}

function capacityOf(value: ReflectValue): number {
  const raw = value.value;
  if (raw instanceof Slice || raw instanceof Channel) return raw.capacity;
  return kindNameOf(value.type) === 'Slice' ? 0 : lengthOfValue(value);
}

function sliceValue(value: ReflectValue, from: number, to: number): ReflectValue {
  const { value: raw, type, readOnly } = value;
  if (typeof raw === 'string') {
    if (from < 0 || to < from || to > raw.length) {
      stringPanic('reflect.Value.Slice: string slice index out of bounds');
    }
    return { type, value: raw.slice(from, to), readOnly };
  }
  const isArray = raw instanceof GoArray;
  if (isArray && !value.addr) stringPanic('reflect.Value.Slice: slice of unaddressable array');
  if (from < 0 || to < from || to > capacityOf(value)) {
    stringPanic('reflect.Value.Slice: slice index out of bounds');
  }
  if (isArray) {
    const element = (underlying(type) as ArrayType).element;
    return {
      type: sliceOf(element),
      value: new Slice(raw.elements, from, to - from, raw.elements.length - from),
      readOnly,
    };
  }
  const slice = raw as Slice | undefined;
  return {
    type,
    value: slice && new Slice(slice.array, slice.offset + from, to - from, slice.capacity - from),
    readOnly,
  };
}

// code-gauge-allow functionCognitiveComplexity -- Checks the arguments in the order in which Go panics about them.
function* callValue(value: ReflectValue, args: Value[]): Suspending<Value> {
  const type = underlying(value.type) as FuncType;
  if (value.value === undefined) stringPanic('reflect.Value.Call: call of nil function');
  const given = args.map((arg) => unwrapValue(arg));
  const fixed = type.variadic ? type.params.length - 1 : type.params.length;
  if (given.length < fixed) stringPanic('reflect: Call with too few input arguments');
  if (!type.variadic && given.length > fixed) stringPanic('reflect: Call with too many input arguments');
  const known = given.map((arg) => {
    if (!arg) stringPanic('reflect: Call using zero Value argument');
    return expectExported(arg, 'Call');
  });
  const passed = known.slice(0, fixed).map((arg, index) => {
    if (!assignableTo(arg.type, type.params[index])) {
      stringPanic(`reflect: Call using ${typeText(arg.type)} as type ${typeText(type.params[index])}`);
    }
    return toGoValue(arg, type.params[index]);
  });
  if (type.variadic) {
    const { element } = type.params[fixed] as SliceType;
    const rest = known.slice(fixed).map((arg) => {
      if (!assignableTo(arg.type, element)) {
        stringPanic(`reflect: cannot use ${typeText(arg.type)} as type ${typeText(element)} in Call`);
      }
      return toGoValue(arg, element);
    });
    passed.push(sliceOfValues(rest));
  }
  const result = yield* resumeFunction(value.value, passed);
  const results = type.results.length > 1 ? (result as Value[]) : type.results.length === 1 ? [result as Value] : [];
  return sliceOfValues(results.map((item, index) => wrapValue({ type: type.results[index], value: item })));
}

export function convertValue(value: ReflectValue, to: Type): ReflectValue {
  if (!convertible(value.type, to)) {
    stringPanic(
      `reflect.Value.Convert: value of type ${typeText(value.type)} cannot be converted to type ${typeText(to)}`
    );
  }
  const { readOnly } = value;
  if (isInterface(to)) return { type: to, value: toGoValue(value, to), readOnly };
  return { type: to, value: conversion(value.type, to)(copyValue(value.value), currentRuntime()), readOnly };
}

// Methods ---------------------------------------------------------------------------------------------------------------

type ValueMethod = [
  kinds: RegExp,
  params: Type[],
  results: Type[],
  impl: (value: ReflectValue, args: Value[]) => Value | Value[],
];

const ANY_KIND = /^(?!Invalid)/;
const INTEGER = /^Int\d*$/;
const UNSIGNED = /^Uint/;
const FLOAT = /^Float/;
const COMPLEX = /^Complex/;
const NILABLE = /^(?:Chan|Func|Map|Pointer|Interface|Slice)$/;
const NO_RESULT = undefined;
const at = (index: Value): number => Number(index as bigint);

const mapTypeOf = (value: ReflectValue): MapType => underlying(value.type) as MapType;

/** The methods that panic with a ValueError when the value is of a kind they do not apply to. */
const KIND_METHODS: Record<string, ValueMethod> = {
  Bool: [/^Bool$/, [], [BOOL], ({ value }) => value],
  Bytes: [
    /^(?:Slice|Array)$/,
    [],
    [BYTES],
    (value) => {
      const type = underlying(value.type) as SliceType | ArrayType;
      if (kindNameOf(type.element) !== 'Uint8') stringPanic(`reflect.Value.Bytes of non-byte ${type.kind}`);
      return type.kind === 'slice' ? value.value : sliceValue(value, 0, type.length).value;
    },
  ],
  Cap: [/^(?:Array|Chan|Slice|Pointer)$/, [], [INT], (value) => BigInt(capacityOf(value))],
  Complex: [COMPLEX, [], [BASIC.complex128], ({ value }) => value],
  Convert: [
    ANY_KIND,
    [REFLECT_TYPE],
    [REFLECT_VALUE],
    (value, [type]) => wrapValue(convertValue(value, typeOfReflectType(type))),
  ],
  Elem: [/^(?:Interface|Pointer)$/, [], [REFLECT_VALUE], (value) => wrapValue(elementValue(value))],
  Field: [/^Struct$/, [INT], [REFLECT_VALUE], (value, [index]) => wrapValue(fieldAt(value, at(index), 'Field'))],
  FieldByIndex: [
    /^Struct$/,
    [sliceOf(INT)],
    [REFLECT_VALUE],
    (value, [index]) => wrapValue(fieldAlong(value, sliceValues(index).map(at), 'FieldByIndex')),
  ],
  FieldByName: [
    /^Struct$/,
    [STRING],
    [REFLECT_VALUE],
    (value, [name]) => {
      structFieldsOf(value.type);
      const found = fieldByName(value.type, utf8Decode(name as string));
      return wrapValue(found && fieldAlong(value, found.index, 'FieldByName'));
    },
  ],
  Float: [FLOAT, [], [FLOAT64], ({ value }) => value],
  Index: [
    /^(?:Array|Slice|String)$/,
    [INT],
    [REFLECT_VALUE],
    (value, [index]) => wrapValue({ ...indexOf(value, at(index)), readOnly: value.readOnly }),
  ],
  Int: [INTEGER, [], [INT64], ({ value }) => value],
  IsNil: [NILABLE, [], [BOOL], ({ value }) => value === undefined],
  IsZero: [ANY_KIND, [], [BOOL], (value) => isZero(value)],
  Len: [/^(?:Array|Chan|Map|Pointer|Slice|String)$/, [], [INT], (value) => BigInt(lengthOfValue(value))],
  MapIndex: [
    /^Map$/,
    [REFLECT_VALUE],
    [REFLECT_VALUE],
    (value, [key]) => {
      const given = unwrapValue(key);
      if (!given) valueErrorPanic('MapIndex', 'Invalid');
      const found = mapIndex(value, assignedTo(given, mapTypeOf(value).key, 'reflect.Value.MapIndex'));
      return wrapValue(found && { ...found, readOnly: value.readOnly ?? given.readOnly });
    },
  ],
  MapKeys: [
    /^Map$/,
    [],
    [VALUE_SLICE],
    (value) => {
      const { key: type } = mapTypeOf(value);
      const { readOnly } = value;
      return sliceOfValues(entriesOf(value).map((entry) => wrapValue({ type, value: entry.key, readOnly })));
    },
  ],
  MapRange: [/^Map$/, [], [pointerTo(MAP_ITER)], (value) => newMapIterator(value)],
  Method: [
    ANY_KIND,
    [INT],
    [REFLECT_VALUE],
    (value, [index]) => {
      const method = exportedMethods(value.type)[at(index)];
      if (!method) stringPanic('reflect: Method index out of range');
      return methodNamed(value, method.name);
    },
  ],
  MethodByName: [
    ANY_KIND,
    [STRING],
    [REFLECT_VALUE],
    (value, [name]) => methodNamed(value, utf8Decode(name as string)),
  ],
  NumField: [/^Struct$/, [], [INT], (value) => BigInt(structFieldsOf(value.type).length)],
  NumMethod: [ANY_KIND, [], [INT], (value) => BigInt(numMethod(value.type))],
  OverflowFloat: [FLOAT, [FLOAT64], [BOOL], (value, [x]) => !fitsFloat(x as number, bitsOf(value.type))],
  OverflowInt: [INTEGER, [INT64], [BOOL], (value, [x]) => BigInt.asIntN(bitsOf(value.type), x as bigint) !== x],
  OverflowUint: [UNSIGNED, [UINT64], [BOOL], (value, [x]) => BigInt.asUintN(bitsOf(value.type), x as bigint) !== x],
  Pointer: [
    /^(?:Chan|Func|Map|Pointer|Slice|String)$/,
    [],
    [BASIC.uintptr],
    ({ value }) => (typeof value === 'object' ? BigInt(addressOf(value)) : 0n),
  ],
  Slice: [
    /^(?:Array|Slice|String)$/,
    [INT, INT],
    [REFLECT_VALUE],
    (value, [from, to]) => wrapValue(sliceValue(value, at(from), at(to))),
  ],
  Type: [ANY_KIND, [], [REFLECT_TYPE], (value) => reflectType(value.type)],
  Uint: [UNSIGNED, [], [UINT64], ({ value }) => value],
};
for (const [name, [kinds, params, results, impl]] of Object.entries(KIND_METHODS)) {
  addMethod(REFLECT_VALUE, name, fn(params, results), (receiver, args) =>
    impl(expectKind(unwrapValue(receiver), name, kinds), args)
  );
}

/** The methods that change the variable that the value was read from. */
const SETTERS: Record<string, [kinds: RegExp, params: Type[], next: (value: ReflectValue, arg: Value) => Value]> = {
  Set: [
    ANY_KIND,
    [REFLECT_VALUE],
    (value, arg) => assignedTo(expectExported(unwrapValue(arg), 'Set'), value.type, 'reflect.Set'),
  ],
  SetBool: [/^Bool$/, [BOOL], (_value, arg) => arg],
  SetBytes: [
    /^Slice$/,
    [BYTES],
    (value, arg) => {
      const { element } = underlying(value.type) as SliceType;
      if (kindNameOf(element) !== 'Uint8') stringPanic('reflect.Value.SetBytes of non-byte slice');
      return arg;
    },
  ],
  SetComplex: [
    COMPLEX,
    [BASIC.complex128],
    (value, arg) => conversion(BASIC.complex128, value.type)(arg as Complex, currentRuntime()),
  ],
  SetFloat: [FLOAT, [FLOAT64], (value, arg) => (bitsOf(value.type) === 32 ? Math.fround(arg as number) : arg)],
  SetInt: [INTEGER, [INT64], wrapInteger],
  SetLen: [
    /^Slice$/,
    [INT],
    (value, arg) => {
      if (at(arg) < 0 || at(arg) > capacityOf(value)) stringPanic('reflect: slice length out of range in SetLen');
      const slice = value.value as Slice | undefined;
      return slice && new Slice(slice.array, slice.offset, at(arg), slice.capacity);
    },
  ],
  SetString: [/^String$/, [STRING], (_value, arg) => arg],
  SetUint: [UNSIGNED, [UINT64], wrapInteger],
  SetZero: [ANY_KIND, [], (value) => reflectedZero(value.type)],
};
for (const [name, [kinds, params, next]] of Object.entries(SETTERS)) {
  addMethod(REFLECT_VALUE, name, fn(params, []), (receiver, [arg]) => {
    const value = unwrapValue(receiver);
    const pointer = expectAssignable(value, name);
    pointer.store(next(expectKind(value, name, kinds), arg));
    return NO_RESULT;
  });
}

function wrapInteger(value: ReflectValue, arg: Value): Value {
  const type = underlying(value.type);
  const { bits, signed } = integerBits(type.kind === 'basic' ? type.basic : 'int');
  return signed ? BigInt.asIntN(bits, arg as bigint) : BigInt.asUintN(bits, arg as bigint);
}

/** The methods that the zero Value also has, or whose panics name something other than the kind. */
const OTHER_METHODS: Record<
  string,
  [params: Type[], results: Type[], impl: (value: ReflectValue | undefined, args: Value[]) => Value | Value[]]
> = {
  Addr: [
    [],
    [REFLECT_VALUE],
    (value) => {
      if (!value?.addr) stringPanic('reflect.Value.Addr of unaddressable value');
      return wrapValue({ type: pointerTo(value.type), value: value.addr, readOnly: value.readOnly });
    },
  ],
  CanAddr: [[], [BOOL], (value) => value?.addr !== undefined],
  CanComplex: [[], [BOOL], (value) => value !== undefined && COMPLEX.test(kindNameOf(value.type))],
  CanConvert: [
    [REFLECT_TYPE],
    [BOOL],
    (value, [type]) => {
      if (!value) valueErrorPanic('CanConvert', 'Invalid');
      const to = typeOfReflectType(type);
      if (!convertible(value.type, to)) return false;
      const array = arrayConversionTarget(to);
      return !array || underlying(value.type).kind !== 'slice' || lengthOf(value) >= array.length;
    },
  ],
  CanFloat: [[], [BOOL], (value) => value !== undefined && FLOAT.test(kindNameOf(value.type))],
  CanInt: [[], [BOOL], (value) => value !== undefined && INTEGER.test(kindNameOf(value.type))],
  CanInterface: [
    [],
    [BOOL],
    (value) => {
      if (!value) valueErrorPanic('CanInterface', 'Invalid');
      return value.readOnly === undefined;
    },
  ],
  CanSet: [[], [BOOL], (value) => value?.addr !== undefined && value.readOnly === undefined],
  CanUint: [[], [BOOL], (value) => value !== undefined && UNSIGNED.test(kindNameOf(value.type))],
  Equal: [
    [REFLECT_VALUE],
    [BOOL],
    (value, [other]) => {
      const right = unwrapValue(other);
      if (!value || !right) return value === right;
      return equalityOf(ANY)(toGoValue(value, ANY), toGoValue(right, ANY));
    },
  ],
  Interface: [[], [ANY], (value) => interfaceOf(value)],
  IsValid: [[], [BOOL], (value) => value !== undefined],
  Kind: [[], [REFLECT_KIND], (value) => kindValue(value ? kindNameOf(value.type) : 'Invalid')],
  SetMapIndex: [
    [REFLECT_VALUE, REFLECT_VALUE],
    [],
    (value, [key, element]) => {
      const map = expectKind(expectExported(value, 'SetMapIndex'), 'SetMapIndex', /^Map$/);
      const type = mapTypeOf(map);
      const hashed = assignedTo(expectExported(unwrapValue(key), 'SetMapIndex'), type.key, 'reflect.Value.SetMapIndex');
      const next = unwrapValue(element);
      const target = map.value as GoMap | undefined;
      if (!next) {
        target?.entries.delete(target.keyOf(hashed));
        return NO_RESULT;
      }
      const stored = assignedTo(expectExported(next, 'SetMapIndex'), type.value, 'reflect.Value.SetMapIndex');
      if (!target) plainPanic('assignment to entry in nil map');
      currentRuntime().allocate(2);
      target.entries.set(target.keyOf(hashed), { key: hashed, value: stored });
      return NO_RESULT;
    },
  ],
  String: [[], [STRING], (value) => utf8Text(value)],
};
for (const [name, [params, results, impl]] of Object.entries(OTHER_METHODS)) {
  addMethod(REFLECT_VALUE, name, fn(params, results), (receiver, args) => impl(unwrapValue(receiver), args));
}
addBlockingMethod(
  REFLECT_VALUE,
  'Call',
  fn([VALUE_SLICE], [VALUE_SLICE]),
  (receiver, [args]) =>
    callValue(expectExported(expectKind(unwrapValue(receiver), 'Call', /^Func$/), 'Call'), sliceValues(args)),
  false
);
REFLECT_VALUE.unsupported = new Set([
  'CallSlice',
  'Clear',
  'Close',
  'Comparable',
  'FieldByIndexErr',
  'FieldByNameFunc',
  'Fields',
  'Grow',
  'InterfaceData',
  'Methods',
  'OverflowComplex',
  'Recv',
  'Send',
  'Seq',
  'Seq2',
  'SetCap',
  'SetIterKey',
  'SetIterValue',
  'SetPointer',
  'Slice3',
  'TryRecv',
  'TrySend',
  'UnsafeAddr',
  'UnsafePointer',
]);

/** `Value.String`, which names the type of a value that is not a string. */
function utf8Text(value: ReflectValue | undefined): string {
  return value && typeof value.value !== 'string' ? utf8Encode(rvString(value)) : rvString(value);
}

function methodNamed(value: ReflectValue, name: string): GoStruct {
  if (isInterface(value.type) && value.value === undefined) stringPanic('reflect: Method on nil interface value');
  return wrapValue(methodByName(value, name));
}

function entriesOf(map: ReflectValue): { key: Value; value: Value }[] {
  spendFor(lengthOf(map));
  return [...((map.value as GoMap | undefined)?.entries.values() ?? [])];
}

// reflect.MapIter ------------------------------------------------------------------------------------------------------

interface MapIterator {
  map: ReflectValue;
  keys: unknown[];
  position: number;
}

function newMapIterator(map: ReflectValue): Pointer {
  spendFor(lengthOf(map));
  const keys = [...((map.value as GoMap | undefined)?.entries.keys() ?? [])];
  const iterator: MapIterator = { map, keys, position: -1 };
  return new Pointer(new Cell(new GoStruct([], { iterator, roots: () => [map.value] })), 'v');
}

function iteratorEntry(receiver: Value, method: string): [MapIterator, { key: Value; value: Value }] {
  const iterator = receiverStruct(receiver).native?.iterator as MapIterator | undefined;
  if (!iterator || iterator.position < 0) stringPanic(`MapIter.${method} called before Next`);
  const entry = (iterator.map.value as GoMap | undefined)?.entries.get(iterator.keys[iterator.position]);
  if (!entry) stringPanic(`MapIter.${method} called on exhausted iterator`);
  return [iterator, entry];
}

addMethod(
  MAP_ITER,
  'Next',
  fn([], [BOOL]),
  (receiver) => {
    const iterator = receiverStruct(receiver).native?.iterator as MapIterator | undefined;
    if (!iterator) stringPanic('MapIter.Next called on an iterator that does not have an associated map Value');
    const map = iterator.map.value as GoMap | undefined;
    do iterator.position++;
    while (iterator.position < iterator.keys.length && !map?.entries.has(iterator.keys[iterator.position]));
    return iterator.position < iterator.keys.length;
  },
  true
);
for (const part of ['key', 'value'] as const) {
  const name = part === 'key' ? 'Key' : 'Value';
  addMethod(
    MAP_ITER,
    name,
    fn([], [REFLECT_VALUE]),
    (receiver) => {
      const [{ map }, entry] = iteratorEntry(receiver, name);
      return wrapValue({ type: mapTypeOf(map)[part], value: entry[part], readOnly: map.readOnly });
    },
    true
  );
}
MAP_ITER.unsupported = new Set(['Reset']);

/** `reflect.MakeMap`. */
export function newMap(type: Type): ReflectValue {
  return { type, value: new GoMap(mapKeyOf((underlying(type) as MapType).key)) };
}
