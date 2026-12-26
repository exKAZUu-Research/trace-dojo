import { convertible } from '../assignability';
import type { Entity } from '../entities';
import { utf8Decode, utf8Encode } from '../literals';
import { addMethod, fn, isOpaque, namedType, opaqueType, perRun } from '../native';
import { GoFatal, GoPanic } from '../runtime';
import { layoutOf } from '../sliceOps';
import { lookupStructTag } from '../structTags';
import {
  BASIC,
  type Field,
  type FuncType,
  identical,
  type InterfaceMethod,
  type InterfaceType,
  isComparable,
  isExported,
  lookupFieldOrMethod,
  missingMethod,
  type NamedType,
  pointerTo,
  sliceOf,
  type StructType,
  type Type,
  typeIdentityKey,
  typeString,
  underlying,
} from '../types';
import { Cell, GoStruct, Iface, Pointer, type Value } from '../values';
import { bitsOf, fieldName, typeName, zeroValue } from './reflection';
import { BOOL, INT, receiverStruct, sliceOfValues, sliceValues, STRING, stringPanic } from './support';
import { assignableTo, fieldByName } from './templateReflect';

/** The kinds in the order of reflect's Kind constants, by their names there. */
const KIND_NAMES = [
  'Invalid',
  'Bool',
  'Int',
  'Int8',
  'Int16',
  'Int32',
  'Int64',
  'Uint',
  'Uint8',
  'Uint16',
  'Uint32',
  'Uint64',
  'Uintptr',
  'Float32',
  'Float64',
  'Complex64',
  'Complex128',
  'Array',
  'Chan',
  'Func',
  'Interface',
  'Map',
  'Pointer',
  'Slice',
  'String',
  'Struct',
  'UnsafePointer',
] as const;
type KindName = (typeof KIND_NAMES)[number];

const KIND = namedType('reflect', 'Kind', BASIC.uint);
addMethod(KIND, 'String', fn([], [STRING]), (receiver) => kindText(Number(receiver as bigint)));

const CHAN_DIR = namedType('reflect', 'ChanDir', INT);
const CHAN_DIRECTIONS = { receive: 1n, send: 2n, both: 3n };
addMethod(
  CHAN_DIR,
  'String',
  fn([], [STRING]),
  (receiver) => ['ChanDir0', '<-chan', 'chan<-', 'chan'][Number(receiver as bigint)] ?? `ChanDir${receiver as bigint}`
);

const STRUCT_TAG = namedType('reflect', 'StructTag', STRING);
const lookupTag = (tag: Value, key: Value): string | undefined => {
  const value = lookupStructTag(tag as string, key as string);
  return value === undefined ? undefined : utf8Encode(value);
};
addMethod(STRUCT_TAG, 'Get', fn([STRING], [STRING]), (receiver, [key]) => lookupTag(receiver, key) ?? '');
addMethod(STRUCT_TAG, 'Lookup', fn([STRING], [STRING, BOOL]), (receiver, [key]) => {
  const value = lookupTag(receiver, key);
  return [value ?? '', value !== undefined];
});

/** `reflect.Value`, whose methods `reflectValue.ts` defines. */
export const REFLECT_VALUE = opaqueType(namedType('reflect', 'Value', { kind: 'struct', fields: [] }));

/** `reflect.Type`; its methods refer to the interface itself, so they follow it. */
export const REFLECT_TYPE = namedType('reflect', 'Type', { kind: 'interface', methods: [] });
REFLECT_TYPE.unsupported = new Set(['CanSeq', 'CanSeq2', 'FieldByNameFunc', 'Fields', 'Ins', 'Methods', 'Outs']);
const RTYPE = opaqueType(namedType('reflect', 'rtype', { kind: 'struct', fields: [] }));

const RTYPE_POINTER = pointerTo(RTYPE);

const structFields = (fields: Record<string, Type>): StructType => ({
  kind: 'struct',
  fields: Object.entries(fields).map(([name, type]) => ({ name, type, embedded: false })),
});
const INT_SLICE = sliceOf(INT);
export const STRUCT_FIELD = namedType(
  'reflect',
  'StructField',
  structFields({
    Name: STRING,
    PkgPath: STRING,
    Type: REFLECT_TYPE,
    Tag: STRUCT_TAG,
    Offset: BASIC.uintptr,
    Index: INT_SLICE,
    Anonymous: BOOL,
  })
);
const METHOD = namedType(
  'reflect',
  'Method',
  structFields({ Name: STRING, PkgPath: STRING, Type: REFLECT_TYPE, Func: REFLECT_VALUE, Index: INT })
);
for (const type of [STRUCT_FIELD, METHOD]) {
  addMethod(type, 'IsExported', fn([], [BOOL]), (receiver) => (receiver as GoStruct).fields[1] === '');
}

/** `*reflect.ValueError`, which a Value method panics with when the value is of a kind it does not apply to. */
const VALUE_ERROR = namedType('reflect', 'ValueError', structFields({ Method: STRING, Kind: KIND }));
addMethod(
  VALUE_ERROR,
  'Error',
  fn([], [STRING]),
  (receiver) => {
    const [method, kind] = receiverStruct(receiver).fields;
    return `reflect: call of ${method as string} on ${kind === 0n ? 'zero' : kindText(Number(kind as bigint))} Value`;
  },
  true
);

export function valueErrorPanic(method: string, kind: KindName): never {
  const error = new GoStruct([`reflect.Value.${method}`, kindValue(kind)]);
  throw new GoPanic(new Iface(pointerTo(VALUE_ERROR), new Pointer(new Cell(error), 'v')));
}

export function kindNameOf(type: Type): KindName {
  const under = underlying(type);
  const name = under.kind === 'basic' ? under.basic : under.kind;
  const capitalized = name.charAt(0).toUpperCase() + name.slice(1);
  return KIND_NAMES.find((kind) => kind === capitalized) ?? 'Invalid';
}

export function kindValue(kind: KindName): bigint {
  return BigInt(KIND_NAMES.indexOf(kind));
}

function kindText(kind: number): string {
  if (kind === 22) return 'ptr';
  if (kind === 26) return 'unsafe.Pointer';
  return KIND_NAMES[kind]?.toLowerCase() ?? `kind${kind}`;
}

// Values of reflect.Type ---------------------------------------------------------------------------------------------

/** One pointer for each type of a run, since programs compare types with ==. */
const typePointers = perRun(() => new Map<string, Value>());

/** A `reflect.Type` value for a type, or nil. */
export function reflectType(type: Type | undefined): Value {
  if (type === undefined) return undefined;
  const pointers = typePointers();
  const key = typeIdentityKey(type);
  let found = pointers.get(key);
  if (!found) {
    found = new Iface(RTYPE_POINTER, new Pointer(new Cell(new GoStruct([], { type })), 'v'));
    pointers.set(key, found);
  }
  return found;
}

/** The type that a non-nil `reflect.Type` value stands for. */
export function typeOfReflectType(value: Value): Type {
  const descriptor = value as Iface | undefined;
  if (descriptor && !identical(descriptor.type, RTYPE_POINTER)) {
    throw new GoFatal(
      `型 ${typeString(descriptor.type)} を reflect.Type として渡すことは、この採点環境では使えません。`
    );
  }
  return typeOfPointer(descriptor?.value);
}

function typeOfPointer(pointer: Value): Type {
  return (receiverStruct(pointer).native as { type: Type }).type;
}

export const typeText = (type: Type): string => utf8Encode(typeString(type));

/**
 * The fields of a struct type. A library type may keep its state outside its declared fields, and reading that type's
 * fields would differ from Go.
 */
export function structFieldsOf(type: Type): Field[] {
  const { fields } = underlying(type) as StructType;
  if (type.kind === 'named' && type.pkg !== 'main' && fields.length === 0 && isOpaque(type)) unsupportedFields(type);
  return fields;
}

export function unsupportedFields(type: Type): never {
  throw new GoFatal(`reflect で型 ${typeString(type)} のフィールドを調べることは、この採点環境では使えません。`);
}

/** The zero value of a type. That of an unexported library type, which only reflect can make, lacks the type's state. */
export function reflectedZero(type: Type): Value {
  if (type.kind === 'named' && type.pkg !== 'main' && !isExported(type.name) && underlying(type).kind === 'struct') {
    throw new GoFatal(`reflect で型 ${typeString(type)} の値を作ることは、この採点環境では使えません。`);
  }
  return zeroValue(type);
}

function structFieldValue(type: Type, index: number[]): GoStruct {
  let owner = type;
  let field: Field | undefined;
  let offset = 0;
  for (const [position, at] of index.entries()) {
    if (position > 0 && underlying(owner).kind === 'pointer') owner = (underlying(owner) as { element: Type }).element;
    underlyingAs(owner, 'struct', 'Field');
    const fields = structFieldsOf(owner);
    if (at < 0 || at >= fields.length) stringPanic('reflect: Field index out of bounds');
    field = fields[at];
    offset = offsetOf(fields, at);
    owner = field.type;
  }
  if (!field) stringPanic('reflect: Field of an empty index');
  return new GoStruct([
    fieldName(field.name),
    isExported(field.name) ? '' : 'main',
    reflectType(field.type),
    field.tag ?? '',
    BigInt(offset),
    sliceOfValues(index.map(BigInt)),
    field.embedded,
  ]);
}

function offsetOf(fields: Field[], index: number): number {
  let offset = 0;
  for (const [at, field] of fields.entries()) {
    const { size, align } = layoutOf(field.type);
    offset = Math.ceil(offset / align) * align;
    if (at === index) return offset;
    offset += size;
  }
  return offset;
}

const NO_FIELD = (): GoStruct => new GoStruct(['', '', undefined, '', 0n, undefined, false]);
const NO_METHOD = (): GoStruct => new GoStruct(['', '', undefined, new GoStruct([]), 0n]);

/** The exported methods that values of the type have, by name, as `Type.Method` numbers them. */
export function exportedMethods(type: Type): InterfaceMethod[] {
  const methods: InterfaceMethod[] = [];
  for (const name of methodNames(type, new Set())) {
    if (!isExported(name)) continue;
    const found = lookupFieldOrMethod(type, name);
    if (found.kind !== 'method' && found.kind !== 'interfaceMethod') continue;
    if (found.kind === 'method' && found.method.typeParams) continue;
    const method = { name, type: found.method.type };
    if (missingMethod(type, { kind: 'interface', methods: [method] })) continue;
    methods.push(method);
  }
  return methods.toSorted((a, b) => (a.name < b.name ? -1 : 1));
}

function methodNames(type: Type, seen: Set<Type>): Set<string> {
  const base = type.kind === 'pointer' ? type.element : type;
  const names = new Set<string>();
  if (seen.has(base)) return names;
  seen.add(base);
  if (base.kind === 'named') {
    if (base.unsupported) {
      throw new GoFatal(`reflect で型 ${typeString(base)} のメソッドを調べることは、この採点環境では使えません。`);
    }
    for (const method of base.methods) names.add(method.name);
  }
  const under = underlying(base);
  if (under.kind === 'interface') for (const method of under.methods) names.add(method.name);
  const embedded = under.kind === 'struct' ? under.fields.filter((field) => field.embedded) : [];
  return new Set([...names, ...embedded.flatMap((field) => [...methodNames(field.type, seen)])]);
}

/** Makes the `Func` of a Method, which `reflectValue.ts` provides, since a type's method is a value. */
let methodFunction: (type: Type, method: InterfaceMethod) => { type: FuncType; value: Value };
export function setMethodFunction(make: typeof methodFunction): void {
  methodFunction = make;
}

function methodValue(type: Type, methods: InterfaceMethod[], index: number): GoStruct {
  const method = methods[index];
  const name = fieldName(method.name);
  if (underlying(type).kind === 'interface') {
    return new GoStruct([name, '', reflectType(method.type), new GoStruct([]), BigInt(index)]);
  }
  const { type: functionType, value } = methodFunction(type, method);
  return new GoStruct([name, '', reflectType(functionType), value, BigInt(index)]);
}

// Methods of reflect.Type ---------------------------------------------------------------------------------------------

function elementOf(type: Type): Type {
  const under = underlying(type);
  if (under.kind === 'map') return under.value;
  if (under.kind === 'pointer' || under.kind === 'slice' || under.kind === 'array' || under.kind === 'chan')
    return under.element;
  return stringPanic(`reflect: Elem of invalid type ${typeText(type)}`);
}

function underlyingAs<K extends Type['kind']>(type: Type, kind: K, method: string): Extract<Type, { kind: K }> {
  const under = underlying(type);
  if (under.kind !== kind) stringPanic(`reflect: ${method} of non-${kind} type ${typeText(type)}`);
  return under as Extract<Type, { kind: K }>;
}

function listed(types: Type[], index: Value): Value {
  const type = types[Number(index as bigint)];
  if (!type) stringPanic('reflect: Func index out of bounds');
  return reflectType(type);
}

type TypeMethod = [params: Type[], results: Type[], impl: (type: Type, args: Value[]) => Value | Value[]];

function overflows(type: Type, name: string, fits: (bits: number) => boolean, kinds: RegExp): boolean {
  if (!kinds.test(kindNameOf(type)))
    stringPanic(`reflect: ${name} of non-${name.slice(8).toLowerCase()} type ${typeText(type)}`);
  return !fits(bitsOf(type));
}

const TYPE_METHODS: Record<string, TypeMethod> = {
  Align: [[], [INT], (type) => BigInt(layoutOf(type).align)],
  AssignableTo: [[REFLECT_TYPE], [BOOL], (type, [other]) => assignableTo(type, typeOfReflectType(other))],
  Bits: [
    [],
    [INT],
    (type) => {
      if (!/^(?:Int|Uint|Float|Complex)/.test(kindNameOf(type))) {
        stringPanic(`reflect: Bits of non-arithmetic Type ${typeText(type)}`);
      }
      return BigInt(bitsOf(type));
    },
  ],
  ChanDir: [[], [CHAN_DIR], (type) => CHAN_DIRECTIONS[underlyingAs(type, 'chan', 'ChanDir').dir]],
  Comparable: [[], [BOOL], (type) => isComparable(type)],
  ConvertibleTo: [[REFLECT_TYPE], [BOOL], (type, [other]) => convertible(type, typeOfReflectType(other))],
  Elem: [[], [REFLECT_TYPE], (type) => reflectType(elementOf(type))],
  Field: [[INT], [STRUCT_FIELD], (type, [index]) => structFieldValue(type, [Number(index as bigint)])],
  FieldAlign: [[], [INT], (type) => BigInt(layoutOf(type).align)],
  FieldByIndex: [
    [INT_SLICE],
    [STRUCT_FIELD],
    (type, [index]) => {
      underlyingAs(type, 'struct', 'FieldByIndex');
      return structFieldValue(type, sliceValues(index).map(Number));
    },
  ],
  FieldByName: [
    [STRING],
    [STRUCT_FIELD, BOOL],
    (type, [name]) => {
      underlyingAs(type, 'struct', 'FieldByName');
      structFieldsOf(type);
      const found = fieldByName(type, utf8Decode(name as string));
      return found ? [structFieldValue(type, found.index), true] : [NO_FIELD(), false];
    },
  ],
  Implements: [
    [REFLECT_TYPE],
    [BOOL],
    (type, [other]) => {
      if (other === undefined) stringPanic('reflect: nil type passed to Type.Implements');
      const target = underlying(typeOfReflectType(other));
      if (target.kind !== 'interface') stringPanic('reflect: non-interface type passed to Type.Implements');
      return !missingMethod(type, target);
    },
  ],
  In: [[INT], [REFLECT_TYPE], (type, [index]) => listed(underlyingAs(type, 'func', 'In').params, index)],
  IsVariadic: [[], [BOOL], (type) => underlyingAs(type, 'func', 'IsVariadic').variadic],
  Key: [[], [REFLECT_TYPE], (type) => reflectType(underlyingAs(type, 'map', 'Key').key)],
  Kind: [[], [KIND], (type) => kindValue(kindNameOf(type))],
  Len: [[], [INT], (type) => BigInt(underlyingAs(type, 'array', 'Len').length)],
  Method: [
    [INT],
    [METHOD],
    (type, [index]) => {
      const methods = exportedMethods(type);
      const at = Number(index as bigint);
      if (at < 0 || at >= methods.length) stringPanic('reflect: Method index out of range');
      return methodValue(type, methods, at);
    },
  ],
  MethodByName: [
    [STRING],
    [METHOD, BOOL],
    (type, [name]) => {
      const methods = exportedMethods(type);
      const at = methods.findIndex((method) => fieldName(method.name) === name);
      return at === -1 ? [NO_METHOD(), false] : [methodValue(type, methods, at), true];
    },
  ],
  Name: [[], [STRING], (type) => utf8Encode(typeName(type))],
  NumField: [
    [],
    [INT],
    (type) => {
      underlyingAs(type, 'struct', 'NumField');
      return BigInt(structFieldsOf(type).length);
    },
  ],
  NumIn: [[], [INT], (type) => BigInt(underlyingAs(type, 'func', 'NumIn').params.length)],
  NumMethod: [[], [INT], (type) => BigInt(numMethod(type))],
  NumOut: [[], [INT], (type) => BigInt(underlyingAs(type, 'func', 'NumOut').results.length)],
  Out: [[INT], [REFLECT_TYPE], (type, [index]) => listed(underlyingAs(type, 'func', 'Out').results, index)],
  OverflowFloat: [
    [BASIC.float64],
    [BOOL],
    (type, [value]) => overflows(type, 'OverflowFloat', (bits) => fitsFloat(value as number, bits), /^Float/),
  ],
  OverflowInt: [
    [BASIC.int64],
    [BOOL],
    (type, [value]) =>
      overflows(type, 'OverflowInt', (bits) => BigInt.asIntN(bits, value as bigint) === value, /^Int\d*$/),
  ],
  OverflowUint: [
    [BASIC.uint64],
    [BOOL],
    (type, [value]) =>
      overflows(type, 'OverflowUint', (bits) => BigInt.asUintN(bits, value as bigint) === value, /^Uint/),
  ],
  PkgPath: [[], [STRING], (type) => (type.kind === 'named' ? type.pkg : '')],
  Size: [
    [],
    [BASIC.uintptr],
    (type) => {
      if (underlying(type).kind === 'struct') structFieldsOf(type);
      return BigInt(layoutOf(type).size);
    },
  ],
  String: [[], [STRING], (type) => typeText(type)],
};

export function fitsFloat(value: number, bits: number): boolean {
  return bits === 64 || !Number.isFinite(value) || Number.isFinite(Math.fround(value));
}

/** The methods of a type that `NumMethod` counts: the exported ones, and every one of an interface. */
export function numMethod(type: Type): number {
  const under = underlying(type);
  return under.kind === 'interface' ? under.methods.length : exportedMethods(type).length;
}

for (const [name, [params, results, impl]] of Object.entries(TYPE_METHODS)) {
  (REFLECT_TYPE.underlying as InterfaceType).methods.push({ name, type: fn(params, results) });
  addMethod(RTYPE, name, fn(params, results), (receiver, args) => impl(typeOfPointer(receiver), args), true);
}

/** The types and constants of the package. */
export const REFLECT_TYPE_MEMBERS: Record<string, Entity> = {
  ...Object.fromEntries(
    (
      [
        ['Type', REFLECT_TYPE],
        ['Kind', KIND],
        ['ChanDir', CHAN_DIR],
        ['StructTag', STRUCT_TAG],
        ['StructField', STRUCT_FIELD],
        ['Method', METHOD],
        ['ValueError', VALUE_ERROR],
      ] satisfies [string, NamedType][]
    ).map(([name, type]) => [name, { kind: 'type', name, type }])
  ),
  ...Object.fromEntries(KIND_NAMES.map((name, index) => [name, constant(name, KIND, index)])),
  Ptr: constant('Ptr', KIND, KIND_NAMES.indexOf('Pointer')),
  RecvDir: constant('RecvDir', CHAN_DIR, 1),
  SendDir: constant('SendDir', CHAN_DIR, 2),
  BothDir: constant('BothDir', CHAN_DIR, 3),
};

export { KIND as REFLECT_KIND };

function constant(name: string, type: Type, value: number): Entity {
  return {
    kind: 'const',
    name,
    type,
    value: { kind: 'int', value: BigInt(value) },
    span: { row: 0, column: 0 },
    used: true,
  };
}
