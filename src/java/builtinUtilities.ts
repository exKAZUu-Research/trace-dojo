import { sized } from './arrayCopy';
import { checkStore } from './builtinClass';
import {
  type Collections,
  compareNatural,
  findEntry,
  itemsOf,
  javaEquals,
  javaHash,
  putEntry,
} from './builtinCollections';
import {
  builtinClassOf,
  checkModifiable,
  mapViewSources,
  sortedValues,
  subListChecks,
  unmodifiableWrappers,
  wrapUnmodifiable,
} from './builtinCollectionSupport';
import { createStore, NO_ENTRY } from './builtinMaps';
import { hasEntries, navigableViews } from './builtinNavigable';
import { stringify } from './builtins';
import { addMethod, newString, type Registry } from './builtinSupport';
import { type BoxableKind, hashOf } from './builtinWrappers';
import { type Frame, throwBuiltin } from './runtime';
import {
  BOOLEAN,
  BYTE,
  CHAR,
  type ClassInfo,
  type ClassType,
  DOUBLE,
  FLOAT,
  INT,
  isPrimitive,
  type JavaType,
  LONG,
  type MethodInfo,
  type NativeMethod,
  sameType,
  SHORT,
  type TypeVariable,
  VOID,
} from './types';
import { defaultValue, JavaArray, JavaObject, toInt32, type Value } from './values';

const PRIMITIVE_ELEMENTS = [INT, LONG, DOUBLE, FLOAT, CHAR, BYTE, SHORT, BOOLEAN];

/** Adds a generic static method, whose signature `signature` builds from its type parameters' types. */
function addGenericStatic(
  cls: ClassInfo,
  name: string,
  typeParameterNames: string[],
  objectType: JavaType,
  signature: (...variables: JavaType[]) => { parameterTypes: JavaType[]; returnType: JavaType; isVarargs?: boolean },
  native: NativeMethod
): MethodInfo {
  const typeParameters = typeParameterNames.map((variableName): TypeVariable => ({
    name: variableName,
    bounds: [objectType],
  }));
  const { parameterTypes, returnType, isVarargs } = signature(
    ...typeParameters.map((variable): JavaType => ({ kind: 'typeVar', variable }))
  );
  const method = addMethod(cls, name, parameterTypes, returnType, true, native);
  method.typeParameters = typeParameters;
  method.isVarargs = isVarargs;
  return method;
}

export function defineUtilities(
  registry: Registry,
  objectClass: ClassInfo,
  stringType: JavaType,
  collections: Collections,
  comparableClass: ClassInfo
): void {
  const objectType = objectClass.type;
  const listOf = (element: JavaType): ClassType => ({ kind: 'class', cls: collections.listClass, args: [element] });
  addGenericStatic(
    collections.listClass,
    'of',
    ['E'],
    objectType,
    (element) => ({ parameterTypes: [{ kind: 'array', element }], returnType: listOf(element), isVarargs: true }),
    (frame, _, [array]) => {
      const values = arrayOf(frame, array).values;
      if (values.includes(undefined)) throwBuiltin(frame, 'NullPointerException');
      return createList(frame, immutableListClass(collections, values.length), [...values]);
    }
  );
  addGenericStatic(
    collections.listClass,
    'copyOf',
    ['E'],
    objectType,
    (element) => ({
      parameterTypes: [
        {
          kind: 'class',
          cls: collections.collectionClass,
          args: [{ kind: 'wildcard', bound: element, isSuper: false }],
        },
      ],
      returnType: listOf(element),
    }),
    (frame, _, [collection]) => {
      const values = itemsOf(frame, collection);
      if (values.includes(undefined)) throwBuiltin(frame, 'NullPointerException');
      return createList(frame, immutableListClass(collections, values.length), [...values]);
    }
  );
  defineMapOf(collections, objectType);
  addGenericStatic(
    collections.setClass,
    'of',
    ['E'],
    objectType,
    (element) => ({
      parameterTypes: [{ kind: 'array', element }],
      returnType: { kind: 'class', cls: collections.setClass, args: [element] },
      isVarargs: true,
    }),
    (frame, _, [array]) => createImmutableSet(frame, collections.immutableSet, arrayOf(frame, array).values)
  );
  defineArrays(registry, objectClass, stringType, collections, listOf);
  defineCollectionsClass(registry, objectClass, collections, comparableClass);
  defineListUtilities(registry.classes.get('Collections') as ClassInfo, collections);
  defineCollectionViews(
    registry.classes.get('Collections') as ClassInfo,
    collections,
    objectClass.type,
    comparableClass
  );
}

/** `Map.of` with up to ten keys and values, as the JDK overloads it. */
function defineMapOf(collections: Collections, objectType: JavaType): void {
  for (let count = 0; count <= 10; count++) {
    addGenericStatic(
      collections.mapClass,
      'of',
      ['K', 'V'],
      objectType,
      (key, value) => ({
        parameterTypes: Array.from({ length: count * 2 }, (_, index) => (index % 2 === 0 ? key : value)),
        returnType: { kind: 'class', cls: collections.mapClass, args: [key, value] },
      }),
      (frame, _, args) => createImmutableMap(frame, collections.immutableMap, args)
    );
  }
}

/** A set of `values`, as `Set.of` makes it, which rejects null and duplicate elements. */
function createImmutableSet(frame: Frame, cls: ClassInfo, values: Value[]): JavaObject {
  const set = frame.runtime.allocateObject(frame, cls);
  createStore(set);
  for (const value of values) {
    if (value === undefined) throwBuiltin(frame, 'NullPointerException');
    if (putEntry(frame, set, value, true) !== NO_ENTRY) {
      throwBuiltin(
        frame,
        'IllegalArgumentException',
        `duplicate element: ${stringify(frame, value, { kind: 'null' })}`
      );
    }
  }
  return set;
}

/**
 * An empty or one-element set (`[element]`) or map (`[key, value]`), as `Collections.emptySet`, `singleton`,
 * `emptyMap`, and `singletonMap` make it, which may hold null.
 */
function createFixedStore(frame: Frame, cls: ClassInfo, entry?: [key: Value, value?: Value]): JavaObject {
  const object = frame.runtime.allocateObject(frame, cls);
  createStore(object);
  if (entry) putEntry(frame, object, entry[0], false, entry[1]);
  return object;
}

/** A map of the keys and values that alternate in `args`, as `Map.of` makes it. */
function createImmutableMap(frame: Frame, cls: ClassInfo, args: Value[]): JavaObject {
  const map = frame.runtime.allocateObject(frame, cls);
  createStore(map);
  for (let index = 0; index < args.length; index += 2) {
    const [key, value] = [args[index], args[index + 1]];
    if (key === undefined || value === undefined) throwBuiltin(frame, 'NullPointerException');
    if (findEntry(frame, map, key)) {
      throwBuiltin(frame, 'IllegalArgumentException', `duplicate key: ${stringify(frame, key, { kind: 'null' })}`);
    }
    putEntry(frame, map, key, false, value);
  }
  return map;
}

/** `Arrays.hashCode` and, except for a boolean array, `Arrays.binarySearch`. */
function defineArraySearches(arraysClass: ClassInfo, element: JavaType, isObject: boolean): void {
  const arrayType: JavaType = { kind: 'array', element };
  addMethod(arraysClass, 'hashCode', [arrayType], INT, true, (frame, _, [array]) =>
    hashArray(frame, array, isObject ? undefined : (element.kind as BoxableKind))
  );
  addMethod(arraysClass, 'fill', [arrayType, INT, INT, element], VOID, true, (frame, _, [array, from, to, value]) => {
    const target = arrayOf(frame, array);
    checkArrayRange(frame, from as number, to as number, target.values.length);
    fillArray(frame, target, value, from as number, to as number);
  });
  if (element === BOOLEAN) return;
  const compare = isObject ? compareNatural : (_: Frame, a: Value, b: Value): number => comparePrimitives(a, b);
  addMethod(arraysClass, 'binarySearch', [arrayType, element], INT, true, (frame, _, [array, key]) =>
    binarySearch(frame, arrayOf(frame, array).values, key, compare)
  );
  addMethod(arraysClass, 'sort', [arrayType, INT, INT], VOID, true, (frame, _, [array, from, to]) => {
    const { values } = arrayOf(frame, array);
    const [start, end] = [from as number, to as number];
    checkArrayRange(frame, start, end, values.length);
    frame.runtime.spend(Math.ceil(((end - start) * Math.log2(end - start + 1)) / 16));
    values.splice(start, end - start, ...sortedValues(values.slice(start, end), (a, b) => compare(frame, a, b)));
  });
}

/** Checks the range of an array that `Arrays.fill` and `Arrays.sort` take, as `Arrays.rangeCheck` does. */
function checkArrayRange(frame: Frame, from: number, to: number, length: number): void {
  if (from > to) throwBuiltin(frame, 'IllegalArgumentException', `fromIndex(${from}) > toIndex(${to})`);
  if (from < 0) throwBuiltin(frame, 'ArrayIndexOutOfBoundsException', `Array index out of range: ${from}`);
  if (to > length) throwBuiltin(frame, 'ArrayIndexOutOfBoundsException', `Array index out of range: ${to}`);
}

/** `Arrays.deepEquals`, which compares nested arrays by their elements and other elements with `equals`. */
function deepEquals(frame: Frame, a: Value, b: Value): boolean {
  if (a === b) return true;
  if (!(a instanceof JavaArray) || !(b instanceof JavaArray)) return javaEquals(frame, a, b);
  if (a.values.length !== b.values.length) return false;
  if (isPrimitive(a.elementType) || isPrimitive(b.elementType)) {
    return sameType(a.elementType, b.elementType) && a.values.every((item, index) => Object.is(item, b.values[index]));
  }
  return a.values.every((item, index) => deepEquals(frame, item, b.values[index]));
}

/** `Arrays.hashCode`, which hashes objects with `hashCode` and primitives of `kind` as their wrappers do. */
function hashArray(frame: Frame, array: Value, kind: BoxableKind | undefined): number {
  if (!(array instanceof JavaArray)) return 0;
  let hash = 1;
  for (const item of array.values) {
    hash = toInt32(Math.imul(31, hash) + (kind ? hashOf(item, kind) : javaHash(frame, item)));
  }
  return hash;
}

/** `Arrays.binarySearch`, which returns `-(insertion point) - 1` for a missing key. */
function binarySearch(
  frame: Frame,
  values: Value[],
  key: Value,
  compare: (frame: Frame, a: Value, b: Value) => number
): number {
  let low = 0;
  let high = values.length - 1;
  while (low <= high) {
    frame.runtime.spend(1);
    const middle = (low + high) >>> 1;
    const order = compare(frame, values[middle], key);
    if (order === 0) return middle;
    if (order < 0) low = middle + 1;
    else high = middle - 1;
  }
  return -(low + 1);
}

function typeOf(variable: TypeVariable): JavaType {
  return { kind: 'typeVar', variable };
}

function classOf(owner: ClassInfo, ...args: JavaType[]): JavaType {
  return { kind: 'class', cls: owner, args };
}

/** A class type whose type arguments are `? extends` the given ones, which a method only reads from. */
function readOnly(owner: ClassInfo, ...args: JavaType[]): JavaType {
  return classOf(owner, ...args.map((arg): JavaType => ({ kind: 'wildcard', bound: arg, isSuper: false })));
}

/**
 * The `Collections` methods that make empty, single-element, and unmodifiable collections, whose unmodifiable views
 * share the elements of the collections they wrap, and `binarySearch`.
 */
function defineCollectionViews(
  cls: ClassInfo,
  collections: Collections,
  objectType: JavaType,
  comparableClass: ClassInfo
): void {
  const { listClass, setClass, mapClass } = collections;
  const generic = (names: string[], define: (...types: JavaType[]) => MethodInfo): void => {
    const variables = names.map((name): TypeVariable => ({ name, bounds: [objectType] }));
    define(...variables.map((variable) => typeOf(variable))).typeParameters = variables;
  };
  generic(['T'], (t) =>
    addMethod(cls, 'emptyList', [], classOf(listClass, t), true, (frame) =>
      createList(frame, collections.emptyList, [])
    )
  );
  generic(['T'], (t) =>
    addMethod(cls, 'singletonList', [t], classOf(listClass, t), true, (frame, _, [value]) =>
      createList(frame, collections.singletonList, [value])
    )
  );
  generic(['T'], (t) =>
    addMethod(cls, 'emptySet', [], classOf(setClass, t), true, (frame) => createFixedStore(frame, collections.emptySet))
  );
  generic(['T'], (t) =>
    addMethod(cls, 'singleton', [t], classOf(setClass, t), true, (frame, _, [value]) =>
      createFixedStore(frame, collections.singletonSet, [value])
    )
  );
  generic(['K', 'V'], (k, v) =>
    addMethod(cls, 'emptyMap', [], classOf(mapClass, k, v), true, (frame) =>
      createFixedStore(frame, collections.emptyMap)
    )
  );
  generic(['K', 'V'], (k, v) =>
    addMethod(cls, 'singletonMap', [k, v], classOf(mapClass, k, v), true, (frame, _, [key, value]) =>
      createFixedStore(frame, collections.singletonMap, [key, value])
    )
  );
  generic(['T'], (t) =>
    addMethod(cls, 'unmodifiableList', [readOnly(listClass, t)], classOf(listClass, t), true, (frame, _, [list]) => {
      if (!(list instanceof JavaObject)) return throwBuiltin(frame, 'NullPointerException');
      // As the JDK's, an unmodifiable list is returned as it is rather than wrapped again.
      const { unmodifiableList: plain, unmodifiableRandomAccessList: randomAccess } = collections;
      if (list.cls === plain || list.cls === randomAccess) return list;
      // Wrapping reads nothing, so a sublist whose list changed fails only when the wrapper is read.
      const items = list.elements ?? itemsOf(frame, list);
      return wrapUnmodifiable(
        createList(frame, unmodifiableListClass(collections, list as JavaObject), items),
        list as JavaObject
      );
    })
  );
  for (const [owner, immutable, names] of [
    [setClass, collections.immutableSet, ['T']],
    [mapClass, collections.immutableMap, ['K', 'V']],
  ] as const) {
    generic([...names], (...types) =>
      addMethod(
        cls,
        `unmodifiable${owner.name}`,
        [readOnly(owner, ...types)],
        classOf(owner, ...types),
        true,
        (frame, _, [source]) => unmodifiableSetOrMap(frame, source, owner, immutable, collections)
      )
    );
  }
  const keyVariable: TypeVariable = { name: 'T', bounds: [objectType] };
  const key = typeOf(keyVariable);
  const comparable: JavaType = {
    kind: 'class',
    cls: comparableClass,
    args: [{ kind: 'wildcard', bound: key, isSuper: true }],
  };
  addMethod(cls, 'binarySearch', [readOnly(listClass, comparable), key], INT, true, (frame, _, [list, target]) =>
    binarySearch(frame, itemsOf(frame, list), target, compareNatural)
  ).typeParameters = [keyVariable];
}

/** `Collections.unmodifiableSet` or `unmodifiableMap` of `source`, a set or map as `owner` tells. */
function unmodifiableSetOrMap(
  frame: Frame,
  source: Value,
  owner: ClassInfo,
  immutable: ClassInfo,
  collections: Collections
): JavaObject {
  if (!(source instanceof JavaObject)) return throwBuiltin(frame, 'NullPointerException');
  // As the JDK's, an unmodifiable set or map is returned as it is rather than wrapped again.
  if (unmodifiableWrappers.has(source) && frame.runtime.isInstance(source, owner)) return source;
  // Like the other builtins, a wrapper reads only the builtin collections, whose elements it can share.
  if (!hasEntries(source) && !source.elements && !mapViewSources.has(source)) itemsOf(frame, source);
  // A set without a store of its own, such as a map's key set, shares its elements, which it reads afresh.
  const mapSource = mapViewSources.get(source);
  const view = frame.runtime.allocateObject(
    frame,
    hasEntries(source) && !mapSource ? immutable : collections.unmodifiableViewSet
  );
  view.store = source.store;
  const navView = navigableViews.get(source);
  if (navView) navigableViews.set(view, navView);
  // A map's view keeps its map's iterators, which traverse the entries they started with.
  if (mapSource) mapViewSources.set(view, mapSource);
  return wrapUnmodifiable(view, source);
}

/**
 * The class of `Collections.unmodifiableList` of `list`, which tells the lists that implement `RandomAccess`, as every
 * list of the JDK's here but `LinkedList` and its views do, from the others.
 */
function unmodifiableListClass(collections: Collections, list: JavaObject): ClassInfo {
  const cls = builtinClassOf(list.cls);
  return cls.name === 'LinkedList' || cls.name === 'Object' || cls === collections.sequentialSubList
    ? collections.unmodifiableList
    : collections.unmodifiableRandomAccessList;
}

/** The class of the list `List.of` and `List.copyOf` return, which the JDK picks by the number of elements. */
function immutableListClass(collections: Collections, length: number): ClassInfo {
  return length === 1 || length === 2 ? collections.pairList : collections.immutableList;
}

function createList(frame: Frame, cls: ClassInfo, elements: Value[]): JavaObject {
  frame.runtime.allocateArray(frame, elements.length);
  const list = frame.runtime.allocateObject(frame, cls);
  list.elements = elements;
  list.modCount = 0;
  return list;
}

function arrayOf(frame: Frame, value: Value): JavaArray {
  if (!(value instanceof JavaArray)) return throwBuiltin(frame, 'NullPointerException');
  return value;
}

// code-gauge-allow functionNcss -- One registration per Arrays method and element type.
// code-gauge-allow functionCognitiveComplexity -- One registration per builtin method, each a small native.
function defineArrays(
  registry: Registry,
  objectClass: ClassInfo,
  stringType: JavaType,
  collections: Collections,
  listOf: (element: JavaType) => ClassType
): void {
  const arraysClass = registry.define('Arrays', objectClass, 'java.util');
  const objectType = objectClass.type;
  const objectArray: JavaType = { kind: 'array', element: objectType };
  const describe = (frame: Frame, value: Value, deep: boolean): string => {
    if (value === undefined) return 'null';
    const array = arrayOf(frame, value);
    frame.runtime.scanString(array.values.length);
    const parts = array.values.map((item) =>
      deep && item instanceof JavaArray ? describe(frame, item, true) : stringify(frame, item, array.elementType)
    );
    return `[${parts.join(', ')}]`;
  };
  for (const element of [...PRIMITIVE_ELEMENTS, objectType]) {
    const arrayType: JavaType = { kind: 'array', element };
    addMethod(arraysClass, 'toString', [arrayType], stringType, true, (frame, _, [array]) =>
      newString(frame, describe(frame, array, false))
    );
    addMethod(arraysClass, 'fill', [arrayType, element], VOID, true, (frame, _, [array, value]) => {
      const target = arrayOf(frame, array);
      frame.runtime.spend(Math.ceil(target.values.length / 64));
      fillArray(frame, target, value, 0, target.values.length);
    });
    addMethod(arraysClass, 'equals', [arrayType, arrayType], BOOLEAN, true, (frame, _, [a, b]) => {
      if (a === b) return true;
      if (!(a instanceof JavaArray) || !(b instanceof JavaArray) || a.values.length !== b.values.length) return false;
      return a.values.every((item, index) =>
        element === objectType
          ? javaEquals(frame, item, b.values[index])
          : // Primitive elements compare as their wrappers do, NaN equal to itself and -0.0 unequal to 0.0.
            Object.is(item, b.values[index])
      );
    });
    if (element !== objectType) {
      addMethod(arraysClass, 'copyOf', [arrayType, INT], arrayType, true, (frame, _, [array, length]) =>
        copyPrefix(frame, arrayOf(frame, array), length as number)
      );
      addMethod(arraysClass, 'copyOfRange', [arrayType, INT, INT], arrayType, true, (frame, _, [array, from, to]) =>
        copyRange(frame, arrayOf(frame, array), from as number, to as number)
      );
    }
    defineArraySearches(arraysClass, element, element === objectType);
    if (element === BOOLEAN) continue;
    addMethod(arraysClass, 'sort', [arrayType], VOID, true, (frame, _, [array]) => {
      const { values } = arrayOf(frame, array);
      frame.runtime.spend(Math.ceil((values.length * Math.log2(values.length + 1)) / 16));
      if (element === objectType) {
        const sorted = sortedValues(values, (a, b) => compareNatural(frame, a, b));
        values.splice(0, values.length, ...sorted);
      } else values.sort(comparePrimitives);
    });
  }
  addMethod(arraysClass, 'deepToString', [objectArray], stringType, true, (frame, _, [array]) =>
    newString(frame, describe(frame, array, true))
  );
  addMethod(arraysClass, 'deepEquals', [objectArray, objectArray], BOOLEAN, true, (frame, _, [a, b]) =>
    deepEquals(frame, a, b)
  );
  const generic = (
    name: string,
    signature: (element: JavaType) => { parameterTypes: JavaType[]; returnType: JavaType; isVarargs?: boolean },
    native: NativeMethod
  ): void => {
    addGenericStatic(arraysClass, name, ['T'], objectType, signature, native);
  };
  generic(
    'copyOf',
    (element) => ({ parameterTypes: [{ kind: 'array', element }, INT], returnType: { kind: 'array', element } }),
    (frame, _, [array, length]) => copyPrefix(frame, arrayOf(frame, array), length as number)
  );
  generic(
    'copyOfRange',
    (element) => ({ parameterTypes: [{ kind: 'array', element }, INT, INT], returnType: { kind: 'array', element } }),
    (frame, _, [array, from, to]) => copyRange(frame, arrayOf(frame, array), from as number, to as number)
  );
  generic(
    'asList',
    (element) => ({ parameterTypes: [{ kind: 'array', element }], returnType: listOf(element), isVarargs: true }),
    // The list shares the array's elements, so writes through either show in both.
    (frame, _, [array]) => createList(frame, collections.fixedSizeList, checkedStores(frame, arrayOf(frame, array)))
  );
}

/**
 * The elements of `array` as a list writes them: each write, by whichever method, is a store into the array, which
 * fails with `ArrayStoreException` where the array's runtime element type forbids the value, after the method's own
 * index checks.
 */
function checkedStores(creator: Frame, array: JavaArray): Value[] {
  const { runtime } = creator;
  return new Proxy(array.values, {
    set: (target, key, value: Value) => {
      if (typeof key === 'string' && /^\d+$/.test(key)) checkStore(runtime.frames.at(-1) ?? creator, array, value);
      return Reflect.set(target, key, value);
    },
  });
}

/** `Arrays.fill` of a range, whose first store fails with `ArrayStoreException` when the array's type forbids it. */
function fillArray(frame: Frame, array: JavaArray, value: Value, from: number, to: number): void {
  if (from < to) checkStore(frame, array, value);
  array.values.fill(value, from, to);
}

/** Orders primitive values as `Arrays.sort` does, with -0.0 before 0.0 and NaN last. */
// code-gauge-allow functionCognitiveComplexity -- Java's order puts -0.0 before 0.0 and NaN last, which takes one branch per case.
function comparePrimitives(a: Value, b: Value): number {
  if (typeof a === 'bigint' && typeof b === 'bigint') return a < b ? -1 : a > b ? 1 : 0;
  const x = a as number;
  const y = b as number;
  if (Number.isNaN(x) || Number.isNaN(y)) return Number.isNaN(x) ? (Number.isNaN(y) ? 0 : 1) : -1;
  if (x === y) return Object.is(x, -0) && Object.is(y, 0) ? -1 : Object.is(x, 0) && Object.is(y, -0) ? 1 : 0;
  return x < y ? -1 : 1;
}

/** `Arrays.copyOf`, which rejects a negative length as the array it would create. */
function copyPrefix(frame: Frame, array: JavaArray, length: number): JavaArray {
  if (length < 0) throwBuiltin(frame, 'NegativeArraySizeException', String(length));
  return copyRange(frame, array, 0, length);
}

/** `Arrays.copyOfRange`, which rejects a reversed range, and then copies through `System.arraycopy`, with its messages. */
function copyRange(frame: Frame, array: JavaArray, from: number, to: number): JavaArray {
  if (to - from < 0) throwBuiltin(frame, 'IllegalArgumentException', `${from} > ${to}`);
  if (from < 0) {
    throwBuiltin(
      frame,
      'ArrayIndexOutOfBoundsException',
      `arraycopy: source index ${from} out of bounds for ${sized(array)}`
    );
  }
  if (from > array.values.length) {
    throwBuiltin(
      frame,
      'ArrayIndexOutOfBoundsException',
      `arraycopy: length ${array.values.length - from} is negative`
    );
  }
  frame.runtime.allocateArray(frame, to - from);
  const values = Array.from({ length: to - from }, (_, index) =>
    from + index < array.values.length ? array.values[from + index] : defaultValue(array.elementType)
  );
  return new JavaArray(array.elementType, values);
}

function elementsOf(frame: Frame, value: Value): Value[] {
  if (!(value instanceof JavaObject)) return throwBuiltin(frame, 'NullPointerException');
  subListChecks.get(value)?.();
  return value.elements ?? itemsOf(frame, value);
}

/**
 * `Collections.rotate`, which moves each element `distance` places on, cyclically, writing only when it moves any,
 * `Collections.fill`, which sets each element in order, and `Collections.disjoint`.
 */
function defineListUtilities(cls: ClassInfo, collections: Collections): void {
  const t: TypeVariable = { name: 'T', bounds: [collections.collectionClass.typeParameters[0].bounds[0] as JavaType] };
  const superT: JavaType = { kind: 'wildcard', bound: { kind: 'typeVar', variable: t }, isSuper: true };
  const fill = addMethod(
    cls,
    'fill',
    [
      { kind: 'class', cls: collections.listClass, args: [superT] },
      { kind: 'typeVar', variable: t },
    ],
    VOID,
    true,
    (frame, _, [list, value]) => {
      const values = elementsOf(frame, list);
      if (values.length > 0) checkModifiable(frame, list, false);
      for (let index = 0; index < values.length; index++) values[index] = value;
    }
  );
  fill.typeParameters = [t];
  defineCopy(cls, collections, t.bounds);
  addMethod(cls, 'rotate', [anyOf(collections.listClass), INT], VOID, true, (frame, _, [list, distance]) => {
    const values = elementsOf(frame, list);
    const size = values.length;
    const shift = size === 0 ? 0 : (((distance as number) % size) + size) % size;
    if (shift === 0) return;
    checkModifiable(frame, list, false);
    const original = [...values];
    for (const [index, value] of original.entries()) values[(index + shift) % size] = value;
  });
  addMethod(
    cls,
    'disjoint',
    [anyOf(collections.collectionClass), anyOf(collections.collectionClass)],
    BOOLEAN,
    true,
    (frame, _, [first, second]) => disjoint(frame, collections, first, second)
  );
}

/** `Collections.disjoint`, which, as the JDK's, looks up in a set or else in the larger collection and iterates the other. */
function disjoint(frame: Frame, collections: Collections, first: Value, second: Value): boolean {
  if (first === undefined || second === undefined) throwBuiltin(frame, 'NullPointerException');
  const { collectionClass, setClass } = collections;
  const sizeOf = (collection: Value): number =>
    frame.runtime.invokeVirtual(frame, collectionClass, 'size', collection, []) as number;
  let [iterated, searched] = [first, second];
  if (frame.runtime.isInstance(first, setClass)) [iterated, searched] = [second, first];
  else if (!frame.runtime.isInstance(second, setClass)) {
    const [firstSize, secondSize] = [sizeOf(first), sizeOf(second)];
    if (firstSize === 0 || secondSize === 0) return true;
    if (firstSize > secondSize) [iterated, searched] = [second, first];
  }
  return elementsOf(frame, iterated).every(
    (value) => frame.runtime.invokeVirtual(frame, collectionClass, 'contains', searched, [value]) !== true
  );
}

/** `Collections.copy`, which sets the first elements of a list to another's, as many as fit. */
function defineCopy(cls: ClassInfo, collections: Collections, bounds: JavaType[]): void {
  const copied: TypeVariable = { name: 'T', bounds };
  const copy = addMethod(
    cls,
    'copy',
    [
      {
        kind: 'class',
        cls: collections.listClass,
        args: [{ kind: 'wildcard', bound: { kind: 'typeVar', variable: copied }, isSuper: true }],
      },
      readOnly(collections.listClass, { kind: 'typeVar', variable: copied }),
    ],
    VOID,
    true,
    (frame, _, [dest, src]) => {
      const values = itemsOf(frame, src);
      const size = frame.runtime.invokeVirtual(frame, collections.collectionClass, 'size', dest, []) as number;
      if (values.length > size) throwBuiltin(frame, 'IndexOutOfBoundsException', 'Source does not fit in dest');
      for (const [index, value] of values.entries()) {
        frame.runtime.invokeVirtual(frame, collections.listClass, 'set', dest, [index, value]);
      }
    }
  );
  copy.typeParameters = [copied];
}

function anyOf(owner: ClassInfo): ClassType {
  return { kind: 'class', cls: owner, args: [{ kind: 'wildcard', bound: undefined, isSuper: false }] };
}

// code-gauge-allow functionCognitiveComplexity -- One registration per builtin method, each a small native.
// code-gauge-allow functionNcss -- One registration per builtin method, each a small native.
function defineCollectionsClass(
  registry: Registry,
  objectClass: ClassInfo,
  collections: Collections,
  comparableClass: ClassInfo
): void {
  const cls = registry.define('Collections', objectClass, 'java.util');
  const objectType = objectClass.type;
  const listOf = (element: JavaType): ClassType => ({ kind: 'class', cls: collections.listClass, args: [element] });
  const collectionOf = (element: JavaType): ClassType => ({
    kind: 'class',
    cls: collections.listClass.interfaces[0],
    args: [element],
  });
  const comparableBound = (variable: TypeVariable): void => {
    variable.bounds = [
      {
        kind: 'class',
        cls: comparableClass,
        args: [{ kind: 'wildcard', bound: { kind: 'typeVar', variable }, isSuper: true }],
      },
    ];
  };
  const sort = addGenericStatic(
    cls,
    'sort',
    ['T'],
    objectType,
    (element) => ({ parameterTypes: [listOf(element)], returnType: VOID }),
    // As the JDK's, it sorts through the list's own sort, which a class may override.
    (frame, _, [list]) => frame.runtime.invokeVirtual(frame, collections.listClass, 'sort', list, [undefined])
  );
  comparableBound((sort.typeParameters as TypeVariable[])[0]);
  for (const [name, sign] of [
    ['max', 1],
    ['min', -1],
  ] as const) {
    const method = addGenericStatic(
      cls,
      name,
      ['T'],
      objectType,
      (element) => ({ parameterTypes: [collectionOf(element)], returnType: element }),
      (frame, _, [collection]) => {
        const values = elementsOf(frame, collection);
        if (values.length === 0) throwBuiltin(frame, 'NoSuchElementException');
        let best = values[0];
        for (const value of values) if (compareNatural(frame, value, best) * sign > 0) best = value;
        return best;
      }
    );
    comparableBound((method.typeParameters as TypeVariable[])[0]);
  }
  addGenericStatic(
    cls,
    'shuffle',
    ['T'],
    objectType,
    (element) => ({
      parameterTypes: [listOf(element), (registry.classes.get('Random') as ClassInfo).type],
      returnType: VOID,
    }),
    (frame, _, [list, random]) => {
      const values = elementsOf(frame, list);
      // A list of fewer than two elements is left as it is, without a write that an unmodifiable one would reject.
      if (values.length > 1) checkModifiable(frame, list, false);
      // Collections.shuffle swaps each position from the end with a random one before it, as Java specifies.
      for (let index = values.length - 1; index > 0; index--) {
        const randomClass = (random as JavaObject).cls;
        const other = frame.runtime.invokeVirtual(frame, randomClass, 'nextInt', random, [index + 1]) as number;
        const value = values[index];
        values[index] = values[other];
        values[other] = value;
      }
    }
  );
  addGenericStatic(
    cls,
    'addAll',
    ['T'],
    objectType,
    (element) => ({
      parameterTypes: [collectionOf({ kind: 'wildcard', bound: element, isSuper: true }), { kind: 'array', element }],
      returnType: BOOLEAN,
      isVarargs: true,
    }),
    (frame, _, [collection, array]) => {
      let changed = false;
      for (const value of arrayOf(frame, array).values) {
        changed =
          frame.runtime.invokeVirtual(frame, collections.listClass.interfaces[0], 'add', collection, [value]) ===
            true || changed;
      }
      return changed;
    }
  );
  addGenericStatic(
    cls,
    'reverse',
    ['T'],
    objectType,
    (element) => ({ parameterTypes: [listOf(element)], returnType: VOID }),
    (frame, _, [list]) => {
      const values = elementsOf(frame, list);
      if (values.length > 1) checkModifiable(frame, list, false);
      values.reverse();
    }
  );
  addGenericStatic(
    cls,
    'swap',
    ['T'],
    objectType,
    (element) => ({ parameterTypes: [listOf(element), INT, INT], returnType: VOID }),
    // As the JDK's l.set(i, l.set(j, l.get(i))), through the list's own methods, which check the indexes and changes.
    (frame, _, [list, i, j]) => {
      const { listClass } = collections;
      const value = frame.runtime.invokeVirtual(frame, listClass, 'get', list, [i]);
      const replaced = frame.runtime.invokeVirtual(frame, listClass, 'set', list, [j, value]);
      frame.runtime.invokeVirtual(frame, listClass, 'set', list, [i, replaced]);
    }
  );
  addGenericStatic(
    cls,
    'frequency',
    ['T'],
    objectType,
    (element) => ({ parameterTypes: [collectionOf(element), objectType], returnType: INT }),
    (frame, _, [collection, target]) =>
      elementsOf(frame, collection).filter((value) => javaEquals(frame, target, value)).length
  );
  addGenericStatic(
    cls,
    'nCopies',
    ['T'],
    objectType,
    (element) => ({ parameterTypes: [INT, element], returnType: listOf(element) }),
    (frame, _, [count, value]) => {
      if ((count as number) < 0) throwBuiltin(frame, 'IllegalArgumentException', `List length = ${count as number}`);
      return createList(
        frame,
        collections.copiesList,
        Array.from({ length: count as number }, () => value)
      );
    }
  );
}
