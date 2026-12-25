// The scheduler never switches goroutines inside a native call, so the plain loads and stores below are atomic.
import type { Entity } from '../entities';
import { equalityOf } from '../equality';
import {
  addMethod,
  definePackage,
  fn,
  genericNamedType,
  namedType,
  nativeFunction,
  opaqueType,
  typeEntity,
  typeParam,
} from '../native';
import { nilPointerPanic } from '../runtimeErrors';
import {
  ANY,
  BASIC,
  EMPTY_INTERFACE,
  type Field,
  identical,
  integerBits,
  type NamedType,
  pointerTo,
  type Type,
} from '../types';
import { type Iface, Pointer, type Value } from '../values';
import { BOOL, receiverStruct, stringPanic } from './support';

type Update = (current: bigint, operand: bigint) => bigint;

const NO_COPY = blankField(namedType('atomic', 'noCopy', { kind: 'struct', fields: [] }));
const ALIGN64 = blankField(namedType('atomic', 'align64', { kind: 'struct', fields: [] }));
const POINTER_EQUAL = equalityOf(pointerTo(BASIC.int));

const INTEGERS = [
  ['Int32', BASIC.int32],
  ['Int64', BASIC.int64],
  ['Uint32', BASIC.uint32],
  ['Uint64', BASIC.uint64],
  ['Uintptr', BASIC.uintptr],
] as const;

const members: Record<string, Entity> = {};
const integerTypes: Record<string, NamedType> = {};

for (const [name, type] of INTEGERS) {
  const { bits, signed } = integerBits(type.basic);
  const wrap = (value: bigint): bigint => (signed ? BigInt.asIntN(bits, value) : BigInt.asUintN(bits, value));
  const updates: [string, Update, 'old' | 'new'][] = [
    ['Add', (current, delta) => wrap(current + delta), 'new'],
    ['And', (current, mask) => current & mask, 'old'],
    ['Or', (current, mask) => current | mask, 'old'],
    ['Swap', (_current, next) => next, 'old'],
  ];
  const pointer = pointerTo(type);
  const struct = opaqueType(
    namedType('atomic', name, {
      kind: 'struct',
      fields: [
        NO_COPY,
        ...(name.endsWith('64') ? [ALIGN64] : []),
        { name: 'v', type, embedded: false } satisfies Field,
      ],
    })
  );
  integerTypes[name] = struct;
  members[name] = typeEntity(struct);
  for (const [operation, update, result] of updates) {
    const apply = (target: Pointer, operand: Value): Value => {
      const old = target.load() as bigint;
      const next = update(old, operand as bigint);
      target.store(next);
      return result === 'new' ? next : old;
    };
    members[`${operation}${name}`] = nativeFunction(
      `${operation}${name}`,
      fn([pointer, type], [type]),
      ([at, operand]) => apply(target(at), operand)
    );
    addMethod(
      struct,
      operation,
      fn([type], [type]),
      (receiver, [operand]) => apply(lastField(receiver), operand),
      true
    );
  }
  addAccess(name, type, struct);
}

const BOOL_STRUCT = opaqueType(
  namedType('atomic', 'Bool', { kind: 'struct', fields: [NO_COPY, { name: 'v', type: BASIC.uint32, embedded: false }] })
);
members.Bool = typeEntity(BOOL_STRUCT);
addMethod(BOOL_STRUCT, 'Load', fn([], [BOOL]), (receiver) => lastField(receiver).load() === 1n, true);
addMethod(
  BOOL_STRUCT,
  'Store',
  fn([BOOL], []),
  (receiver, [value]) => {
    lastField(receiver).store(value ? 1n : 0n);
    return;
  },
  true
);
addMethod(
  BOOL_STRUCT,
  'Swap',
  fn([BOOL], [BOOL]),
  (receiver, [value]) => {
    const field = lastField(receiver);
    const old = field.load() === 1n;
    field.store(value ? 1n : 0n);
    return old;
  },
  true
);
addMethod(
  BOOL_STRUCT,
  'CompareAndSwap',
  fn([BOOL, BOOL], [BOOL]),
  (receiver, [old, next]) => {
    const field = lastField(receiver);
    if ((field.load() === 1n) !== old) return false;
    field.store(next ? 1n : 0n);
    return true;
  },
  true
);

// atomic.Pointer[T] --------------------------------------------------------------------------------------------------

const POINTER = genericNamedType(
  'atomic',
  'Pointer',
  [typeParam('T', EMPTY_INTERFACE)],
  ([element]) => ({
    kind: 'struct',
    // Go keeps an unsafe.Pointer; the pointer's own type prints the same address.
    fields: [
      blankField({ kind: 'array', length: 0, element: pointerTo(element) }),
      NO_COPY,
      { name: 'v', type: pointerTo(element), embedded: false },
    ],
  }),
  (type, [element]) => {
    opaqueType(type);
    addAccessMethods(type, pointerTo(element), POINTER_EQUAL);
  }
);
members.Pointer = POINTER.entity;

// atomic.Value ---------------------------------------------------------------------------------------------------------

const VALUE = opaqueType(
  namedType('atomic', 'Value', { kind: 'struct', fields: [{ name: 'v', type: ANY, embedded: false }] })
);
members.Value = typeEntity(VALUE);

function checkStored(operation: string, field: Pointer, value: Value): void {
  if (value === undefined) stringPanic(`sync/atomic: ${operation} of nil value into Value`);
  const current = field.load() as Iface | undefined;
  if (current && !identical(current.type, (value as Iface).type))
    stringPanic(`sync/atomic: ${operation} of inconsistently typed value into Value`);
}

addMethod(VALUE, 'Load', fn([], [ANY]), (receiver) => lastField(receiver).load(), true);
addMethod(
  VALUE,
  'Store',
  fn([ANY], []),
  (receiver, [value]) => {
    const field = lastField(receiver);
    checkStored('store', field, value);
    field.store(value);
    return;
  },
  true
);
addMethod(
  VALUE,
  'Swap',
  fn([ANY], [ANY]),
  (receiver, [value]) => {
    const field = lastField(receiver);
    checkStored('swap', field, value);
    const old = field.load();
    field.store(value);
    return old;
  },
  true
);
addMethod(
  VALUE,
  'CompareAndSwap',
  fn([ANY, ANY], [BOOL]),
  (receiver, [old, next]) => {
    const field = lastField(receiver);
    if (next === undefined) stringPanic('sync/atomic: compare and swap of nil value into Value');
    if (old !== undefined && !identical((old as Iface).type, (next as Iface).type))
      stringPanic('sync/atomic: compare and swap of inconsistently typed values');
    const current = field.load();
    if (current !== undefined) checkStored('compare and swap', field, next);
    if (!equalityOf(ANY)(current, old)) return false;
    field.store(next);
    return true;
  },
  true
);

export const ATOMIC_INT32 = integerTypes.Int32;
export const ATOMIC_UINT64 = integerTypes.Uint64;
export const ATOMIC_BOOL = BOOL_STRUCT;
export const ATOMIC_PACKAGE = definePackage('sync/atomic', members, [
  'AddPointer',
  'CompareAndSwapPointer',
  'LoadPointer',
  'StorePointer',
  'SwapPointer',
]);

function addAccess(name: string, type: Type, struct: NamedType): void {
  const pointer = pointerTo(type);
  members[`Load${name}`] = nativeFunction(`Load${name}`, fn([pointer], [type]), ([at]) => target(at).load());
  members[`Store${name}`] = nativeFunction(`Store${name}`, fn([pointer, type], []), ([at, value]) => {
    target(at).store(value);
    return;
  });
  members[`CompareAndSwap${name}`] = nativeFunction(
    `CompareAndSwap${name}`,
    fn([pointer, type, type], [BOOL]),
    ([at, old, next]) => compareAndSwap(target(at), old, next, (a, b) => a === b)
  );
  addMethod(struct, 'Load', fn([], [type]), (receiver) => lastField(receiver).load(), true);
  addStoreMethods(struct, type, (a, b) => a === b);
}

function addAccessMethods(struct: NamedType, type: Type, equal: (a: Value, b: Value) => boolean): void {
  addMethod(struct, 'Load', fn([], [type]), (receiver) => lastField(receiver).load(), true);
  addMethod(
    struct,
    'Swap',
    fn([type], [type]),
    (receiver, [next]) => {
      const field = lastField(receiver);
      const old = field.load();
      field.store(next);
      return old;
    },
    true
  );
  addStoreMethods(struct, type, equal);
}

function addStoreMethods(struct: NamedType, type: Type, equal: (a: Value, b: Value) => boolean): void {
  addMethod(
    struct,
    'Store',
    fn([type], []),
    (receiver, [value]) => {
      lastField(receiver).store(value);
      return;
    },
    true
  );
  addMethod(
    struct,
    'CompareAndSwap',
    fn([type, type], [BOOL]),
    (receiver, [old, next]) => compareAndSwap(lastField(receiver), old, next, equal),
    true
  );
}

function compareAndSwap(at: Pointer, old: Value, next: Value, equal: (a: Value, b: Value) => boolean): boolean {
  if (!equal(at.load(), old)) return false;
  at.store(next);
  return true;
}

function target(value: Value): Pointer {
  if (!(value instanceof Pointer)) nilPointerPanic();
  return value;
}

/** The field that holds the value of an atomic type, which follows its blank fields. */
function lastField(receiver: Value): Pointer {
  const { fields } = receiverStruct(receiver);
  return new Pointer(fields, fields.length - 1);
}

function blankField(type: Type): Field {
  return { name: '_', type, embedded: false };
}
