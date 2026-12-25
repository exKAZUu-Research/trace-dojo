import type { Entity } from '../entities';
import { equalityOf } from '../equality';
import {
  currentRuntime,
  definePackage,
  fn,
  genericFunction,
  nativeFunc,
  nativeFunction,
  typeEntity,
  typeParam,
} from '../native';
import { appendValues } from '../sliceOps';
import {
  ANY,
  EMPTY_INTERFACE,
  funcType,
  identical,
  isComparable,
  pointerTo,
  sliceOf,
  type SliceType,
  type Type,
  underlying,
} from '../types';
import { copyValue, GoMap, GoStruct, Pointer, Slice, type Value } from '../values';
import { newVariable } from './reflection';
import {
  kindNameOf,
  REFLECT_TYPE,
  REFLECT_TYPE_MEMBERS,
  REFLECT_VALUE,
  reflectedZero,
  reflectType,
  typeOfReflectType,
  typeText,
  valueErrorPanic,
} from './reflectTypes';
import {
  assignedTo,
  componentsOf,
  elementValue,
  MAP_ITER,
  newMap,
  type ReflectValue,
  unwrapValue,
  wrapValue,
} from './reflectValue';
import { BOOL, INT, sliceValues, spendFor, stringPanic } from './support';
import { mapIndex, valueOf } from './templateReflect';

const TYPE_TO_TYPE = fn([REFLECT_TYPE], [REFLECT_TYPE]);
const TYPE_TO_VALUE = fn([REFLECT_TYPE], [REFLECT_VALUE]);
const pointerToType = ([type]: Value[]): Value => reflectType(pointerTo(typeOfReflectType(type)));
const allocate = (count: number): void => currentRuntime().allocate(count);

const T = typeParam('T', EMPTY_INTERFACE);

const members: Record<string, Entity> = {
  ...REFLECT_TYPE_MEMBERS,
  Value: typeEntity(REFLECT_VALUE),
  MapIter: typeEntity(MAP_ITER),
  TypeOf: nativeFunction('TypeOf', fn([ANY], [REFLECT_TYPE]), ([value]) => reflectType(valueOf(value)?.type)),
  ValueOf: nativeFunction('ValueOf', fn([ANY], [REFLECT_VALUE]), ([value]) => wrapValue(valueOf(value))),
  TypeFor: genericFunction(
    'TypeFor',
    [T],
    funcType([], [REFLECT_TYPE]),
    ([type]) =>
      () =>
        reflectType(type)
  ),
  DeepEqual: nativeFunction('DeepEqual', fn([ANY, ANY], [BOOL]), ([a, b]) =>
    deepEqual(valueOf(a), valueOf(b), new Map())
  ),
  Zero: nativeFunction('Zero', TYPE_TO_VALUE, ([reflected]) => {
    const type = typeOfReflectType(reflected);
    return wrapValue({ type, value: reflectedZero(type) });
  }),
  New: nativeFunction('New', TYPE_TO_VALUE, ([reflected]) => {
    const type = typeOfReflectType(reflected);
    return wrapValue({ type: pointerTo(type), value: newVariable(type, reflectedZero(type)) });
  }),
  Indirect: nativeFunction('Indirect', fn([REFLECT_VALUE], [REFLECT_VALUE]), ([struct]) => {
    const value = unwrapValue(struct);
    return value && kindNameOf(value.type) === 'Pointer' ? wrapValue(elementValue(value)) : struct;
  }),
  PointerTo: nativeFunction('PointerTo', TYPE_TO_TYPE, pointerToType),
  PtrTo: nativeFunction('PtrTo', TYPE_TO_TYPE, pointerToType),
  SliceOf: nativeFunction('SliceOf', TYPE_TO_TYPE, ([type]) => reflectType(sliceOf(typeOfReflectType(type)))),
  MapOf: nativeFunction('MapOf', fn([REFLECT_TYPE, REFLECT_TYPE], [REFLECT_TYPE]), ([key, value]) => {
    const keyType = typeOfReflectType(key);
    if (!isComparable(keyType)) stringPanic(`reflect.MapOf: invalid key type ${typeText(keyType)}`);
    return reflectType({ kind: 'map', key: keyType, value: typeOfReflectType(value) });
  }),
  MakeSlice: nativeFunction('MakeSlice', fn([REFLECT_TYPE, INT, INT], [REFLECT_VALUE]), ([reflected, len, cap]) => {
    const type = typeOfReflectType(reflected);
    const under = underlying(type);
    if (under.kind !== 'slice') stringPanic('reflect.MakeSlice of non-slice type');
    const [length, capacity] = [Number(len as bigint), Number(cap as bigint)];
    if (length < 0) stringPanic('reflect.MakeSlice: negative len');
    if (capacity < 0) stringPanic('reflect.MakeSlice: negative cap');
    if (length > capacity) stringPanic('reflect.MakeSlice: len > cap');
    allocate(capacity);
    const elements = Array.from({ length: capacity }, () => reflectedZero(under.element));
    return wrapValue({ type, value: new Slice(elements, 0, length, capacity) });
  }),
  MakeMap: nativeFunction('MakeMap', TYPE_TO_VALUE, ([type]) => makeMap(type)),
  MakeMapWithSize: nativeFunction('MakeMapWithSize', fn([REFLECT_TYPE, INT], [REFLECT_VALUE]), ([type]) =>
    makeMap(type)
  ),
  Append: nativeFunction(
    'Append',
    fn([REFLECT_VALUE, sliceOf(REFLECT_VALUE)], [REFLECT_VALUE], true),
    ([to, added]) => {
      const slice = sliceArgument(to, 'Append');
      const { element } = underlying(slice.type) as SliceType;
      const values = sliceValues(added).map((struct) => {
        const value = unwrapValue(struct);
        if (!value) valueErrorPanic('Append', 'Invalid');
        return assignedTo(value, element, 'reflect.Set');
      });
      return appended(slice, values);
    }
  ),
  AppendSlice: nativeFunction('AppendSlice', fn([REFLECT_VALUE, REFLECT_VALUE], [REFLECT_VALUE]), ([to, from]) => {
    const slice = sliceArgument(to, 'AppendSlice');
    const other = sliceArgument(from, 'AppendSlice');
    if (!identical(slice.type, other.type)) {
      stringPanic(`reflect.AppendSlice: ${typeText(slice.type)} != ${typeText(other.type)}`);
    }
    return appended(slice, sliceValues(other.value));
  }),
  Swapper: nativeFunction('Swapper', fn([ANY], [fn([INT, INT], [])]), ([boxed]) => {
    const value = valueOf(boxed);
    if (!value || kindNameOf(value.type) !== 'Slice')
      valueErrorPanic('Swapper', value ? kindNameOf(value.type) : 'Invalid');
    const slice = value.value as Slice | undefined;
    return nativeFunc(
      ([i, j]) => {
        const [a, b] = [Number(i as bigint), Number(j as bigint)];
        if (!slice || Math.min(a, b) < 0 || Math.max(a, b) >= slice.length) {
          stringPanic('reflect: slice index out of range');
        }
        const first = copyValue(slice.get(a));
        slice.set(a, slice.get(b));
        slice.set(b, first);
        return [];
      },
      [slice]
    );
  }),
};

export const REFLECT_PACKAGE = definePackage('reflect', members, [
  'ArrayOf',
  'ChanOf',
  'Copy',
  'FuncOf',
  'MakeChan',
  'MakeFunc',
  'NewAt',
  'Select',
  'SelectCase',
  'SelectDefault',
  'SelectDir',
  'SelectRecv',
  'SelectSend',
  'SliceAt',
  'SliceHeader',
  'StringHeader',
  'StructOf',
  'TypeAssert',
  'VisibleFields',
]);

function makeMap(reflected: Value): Value {
  const type = typeOfReflectType(reflected);
  if (kindNameOf(type) !== 'Map') stringPanic('reflect.MakeMapWithSize of non-map type');
  return wrapValue(newMap(type));
}

function sliceArgument(struct: Value, method: string): ReflectValue {
  const value = unwrapValue(struct);
  const kind = value ? kindNameOf(value.type) : 'Invalid';
  if (!value || kind !== 'Slice') valueErrorPanic(method, kind);
  return value;
}

function appended(slice: ReflectValue, values: Value[]): Value {
  const { element } = underlying(slice.type) as SliceType;
  const value = appendValues(slice.value as Slice | undefined, values, element, () => reflectedZero(element), allocate);
  return wrapValue({ type: slice.type, value });
}

/** `reflect.DeepEqual`; `visited` holds the pairs whose comparison has begun, which a cycle reaches again. */
// code-gauge-allow functionCognitiveComplexity -- Follows deepValueEqual, one case per kind.
// code-gauge-allow functionNcss -- Follows deepValueEqual, one case per kind.
function deepEqual(a: ReflectValue | undefined, b: ReflectValue | undefined, visited: Map<Value, Set<Value>>): boolean {
  if (!a || !b) return a === b;
  if (!identical(a.type, b.type)) return false;
  spendFor(1);
  const [x, y] = [a.value, b.value];
  if (x === undefined || y === undefined) return x === y;
  const kind = kindNameOf(a.type);
  if (kind === 'Func') return false;
  if (x instanceof Pointer ? x.equals(y as Pointer) : x instanceof GoMap && x === y) return true;
  if (x instanceof Pointer || x instanceof Slice || x instanceof GoMap) {
    const compared = visited.get(x) ?? new Set();
    if (compared.has(y)) return true;
    visited.set(x, compared.add(y));
  }
  if (kind === 'Pointer' || kind === 'Interface') return deepEqual(elementValue(a), elementValue(b), visited);
  if (x instanceof GoMap) {
    if (x.entries.size !== (y as GoMap).entries.size) return false;
    const { value: type } = underlying(a.type) as Extract<Type, { kind: 'map' }>;
    return [...x.entries.values()].every(({ key, value }) => {
      const other = mapIndex(b, key);
      return other !== undefined && deepEqual({ type, value }, other, visited);
    });
  }
  if (x instanceof Slice && y instanceof Slice) {
    if (x.length !== y.length) return false;
    if (x.array === y.array && x.offset === y.offset) return true;
    return componentsEqual(a, b, visited);
  }
  if (kind === 'Array' || x instanceof GoStruct) return componentsEqual(a, b, visited);
  return equalityOf(a.type)(x, y);
}

function componentsEqual(a: ReflectValue, b: ReflectValue, visited: Map<Value, Set<Value>>): boolean {
  const others = componentsOf(b);
  return componentsOf(a).every((component, index) => deepEqual(component, others[index], visited));
}
