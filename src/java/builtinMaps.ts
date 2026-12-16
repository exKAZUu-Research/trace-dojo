// code-gauge-allow-file fileNcss -- The set and map classes, which share one hash and tree store and its views.
import { classObjectOf } from './builtinClass';
import {
  builtinClassOf,
  checkModifiable,
  classType,
  compareNatural,
  type Context,
  createIterator,
  defaultRemoveClasses,
  defineSetEquality,
  describe,
  eagerlyRejectingClasses,
  itemsOf,
  javaEquals,
  javaHash,
  linkOverrides,
  type MapViewSource,
  mapViewSources,
  rejectNullLookups,
  singletonClasses,
  touch,
  uncountedMapClasses,
  unmodifiableClasses,
  unwrapped,
} from './builtinCollectionSupport';
import { callFunction } from './builtinFunctions';
import { accessedEntry, defineLinkedHashMapOrder, evictionOf, recordAccess } from './builtinLinkedHashMap';
import {
  backingOf,
  backingStoreOf,
  checkInRange,
  clearNavigableView,
  comparatorSuperType,
  createNavigableView,
  defineNavigableMapViews,
  defineNavigableSetViews,
  defineSortedMapInterfaces,
  deriveDescendingView,
  firstEntryOf,
  hasEntries,
  inRange,
  linkSortedComparators,
  type NavigableView,
  navigableViews,
  nearestEntryOf,
  orderedEntriesOf,
  replaceMethod,
  viewStateOf,
} from './builtinNavigable';
import { stringify } from './builtins';
import {
  addAbstractMethod,
  addConstructor,
  addInterface,
  addMethod,
  addTypeParameters,
  defineInterface,
  newString,
  type Registry,
} from './builtinSupport';
import { type Frame, throwBuiltin } from './runtime';
import { BOOLEAN, type ClassInfo, INT, type JavaType, type NativeMethod, type TypeVariable, VOID } from './types';
import { HashStore, JavaArray, JavaObject, toInt32, type Value } from './values';

/**
 * `HashSet`, `LinkedHashSet`, `TreeSet`, and the classes of the sets `Set.of`, `Collections.emptySet`, and
 * `Collections.singleton` return, which this returns.
 */
export function defineSets(
  context: Context,
  setClass: ClassInfo,
  collectionClass: ClassInfo,
  itrClass: ClassInfo,
  sorted: { sortedSetClass: ClassInfo; navigableSetClass: ClassInfo }
): { immutableSet: ClassInfo; emptySet: ClassInfo; singletonSet: ClassInfo } {
  for (const name of ['HashSet', 'LinkedHashSet', 'TreeSet'])
    defineSetClass(context, name, setClass, collectionClass, itrClass, sorted);
  defineEnumSet(context, defineSetClass(context, 'EnumSet', setClass, collectionClass, itrClass), collectionClass);
  const collectionsSet = (name: string): ClassInfo =>
    restrictToImmutable(
      context.registry,
      defineSetClass(context, `Collections$${name}`, setClass, collectionClass, itrClass),
      name,
      true
    );
  const singletonSet = collectionsSet('SingletonSet');
  singletonClasses.add(singletonSet);
  return {
    immutableSet: restrictToImmutable(
      context.registry,
      defineSetClass(context, 'ImmutableCollections$SetN', setClass, collectionClass, itrClass),
      'SetN'
    ),
    emptySet: collectionsSet('EmptySet'),
    singletonSet,
  };
}

// code-gauge-allow functionNcss -- One registration per builtin method, each a small native.
function defineSetClass(
  context: Context,
  name: string,
  setClass: ClassInfo,
  collectionClass: ClassInfo,
  itrClass: ClassInfo,
  sorted?: { sortedSetClass: ClassInfo; navigableSetClass: ClassInfo }
): ClassInfo {
  const cls = context.registry.define(name, context.objectClass, 'java.util');
  const [element] = addTypeParameters(cls, ['E'], context.objectType);
  const isTreeSet = name === 'TreeSet' && sorted !== undefined;
  addInterface(cls, classType(isTreeSet ? sorted.navigableSetClass : setClass, element));
  addConstructor(cls, [], (_, receiver) => createStore(receiver));
  if (isTreeSet) {
    addTreeSetConstructors(cls, element, sorted.sortedSetClass);
    defineNavigation(cls, element, false);
  } else {
    addConstructor(cls, [INT], (_, receiver, [capacity]) => createStore(receiver, tableSizeFor(capacity as number)));
  }
  addConstructor(
    cls,
    [classType(collectionClass, { kind: 'wildcard', bound: element, isSuper: false })],
    (frame, receiver, [source]) => {
      const items = [...itemsOf(frame, source)];
      // JDK 19 and later size the table for at least 12 elements, as HashMap.newHashMap(Math.max(size, 12)) does.
      createStore(receiver, tableSizeFor(Math.ceil(Math.max(items.length, 12) / 0.75)));
      for (const item of items) putEntry(frame, receiver, item, true);
      return;
    }
  );
  addMethod(cls, 'size', [], INT, false, (frame, receiver) =>
    navigableViews.has(receiver as JavaObject)
      ? orderedEntriesOf(frame, receiver).length
      : storeOf(receiver).entries.length
  );
  addMethod(cls, 'isEmpty', [], BOOLEAN, false, (frame, receiver) =>
    navigableViews.has(receiver as JavaObject)
      ? firstEntryOf(frame, receiver, false) === undefined
      : storeOf(receiver).entries.length === 0
  );
  addMethod(
    cls,
    'contains',
    [context.objectType],
    BOOLEAN,
    false,
    (frame, receiver, [value]) => findEntry(frame, receiver, value) !== undefined
  );
  addMethod(
    cls,
    'add',
    [element],
    BOOLEAN,
    false,
    (frame, receiver, [value]) => putEntry(frame, receiver, value, true) === NO_ENTRY
  );
  addMethod(
    cls,
    'remove',
    [context.objectType],
    BOOLEAN,
    false,
    (frame, receiver, [value]) => removeEntry(frame, receiver, value) !== NO_ENTRY
  );
  addMethod(cls, 'clear', [], VOID, false, (frame, receiver) => {
    clearNavigableView(frame, receiver);
  });
  addMethod(
    cls,
    'addAll',
    [classType(collectionClass, { kind: 'wildcard', bound: element, isSuper: false })],
    BOOLEAN,
    false,
    (frame, receiver, [source]) => {
      let changed = false;
      for (const item of itemsOf(frame, source))
        changed = putEntry(frame, receiver, item, true) === NO_ENTRY || changed;
      return changed;
    }
  );
  addMethod(cls, 'iterator', [], { kind: 'class', cls: itrClass, args: [element] }, false, (frame, receiver) => {
    const items = keysOf(frame, receiver);
    return createIterator(
      frame,
      itrClass,
      receiver as JavaObject,
      () => items,
      (removeFrame, index) => {
        checkModifiable(removeFrame, receiver, true);
        removeEntry(removeFrame, receiver, items[index]);
      },
      true
    );
  });
  addMethod(cls, 'toString', [], context.stringType, false, (frame, receiver) =>
    newString(
      frame,
      `[${keysOf(frame, receiver)
        .map((item) => describe(frame, item, receiver))
        .join(', ')}]`
    )
  );
  defineSetEquality(cls, context, setClass);
  if (isTreeSet) {
    defineNavigableSetViews(
      cls,
      element,
      { sortedSetClass: sorted.sortedSetClass, navigableSetClass: sorted.navigableSetClass, itrClass },
      (frame, _, view) => createNavigableView(frame, cls, view),
      (frame, receiver, key) => {
        checkModifiable(frame, receiver, true);
        removeEntry(frame, receiver, key);
      }
    );
  } else {
    linkOverrides(cls);
  }
  return cls;
}

function addTreeSetConstructors(cls: ClassInfo, element: JavaType, sortedSetClass: ClassInfo): void {
  addSortedConstructor(cls, element);
  addConstructor(cls, [classType(sortedSetClass, element)], (frame, receiver, [source]) => {
    if (!(source instanceof JavaObject)) return throwBuiltin(frame, 'NullPointerException');
    const comparator = frame.runtime.invokeVirtual(frame, sortedSetClass, 'comparator', source, []);
    createStore(receiver, 16, comparator);
    for (const item of itemsOf(frame, source)) putEntry(frame, receiver, item, true);
    return;
  });
}

// code-gauge-allow functionNcss -- One registration per map class and view, each a short call.
export function defineHashMap(
  context: Context,
  views: {
    setClass: ClassInfo;
    collectionClass: ClassInfo;
    snapshotSet: ClassInfo;
    snapshotCollection: ClassInfo;
    itrClass: ClassInfo;
    sortedSetClass: ClassInfo;
    navigableSetClass: ClassInfo;
  }
): {
  mapClass: ClassInfo;
  sortedMapClass: ClassInfo;
  navigableMapClass: ClassInfo;
  ascendingSubMap: ClassInfo;
  descendingSubMap: ClassInfo;
  treeMapKeySet: ClassInfo;
  immutableMap: ClassInfo;
  emptyMap: ClassInfo;
  singletonMap: ClassInfo;
} {
  const { registry, objectType } = context;
  const mapClass = defineInterface(registry, 'Map', 'java.util');
  const [mapKey, mapValue] = addTypeParameters(mapClass, ['K', 'V'], objectType);
  const entryClass = defineInterface(registry, 'Entry', 'java.util');
  registry.classes.delete('Entry');
  entryClass.enclosing = mapClass;
  entryClass.binaryName = 'Map$Entry';
  mapClass.memberTypes.set('Entry', entryClass);
  const [entryKey, entryValue] = addTypeParameters(entryClass, ['K', 'V'], objectType);
  addAbstractMethod(entryClass, 'getKey', [], entryKey);
  addAbstractMethod(entryClass, 'getValue', [], entryValue);
  addAbstractMethod(entryClass, 'setValue', [entryValue], entryValue);
  const nodeClass = defineEntryNode(context, entryClass);
  for (const [name, parameters, returnType] of mapSignatures(mapKey, mapValue, context, entryClass, views)) {
    addAbstractMethod(mapClass, name, parameters, returnType);
  }
  const { sortedMapClass, navigableMapClass } = defineSortedMapInterfaces(context, {
    mapClass,
    entryClass,
    navigableSetClass: views.navigableSetClass,
  });
  const defineClass = (name: string, qualifiedName = name, isHidden = false): ClassInfo => {
    const cls = registry.define(qualifiedName, context.objectClass, 'java.util');
    if (isHidden) {
      registry.classes.delete(qualifiedName);
      cls.name = name;
    }
    const [key, value] = addTypeParameters(cls, ['K', 'V'], objectType);
    const isNavigable = name === 'TreeMap' || name === 'AscendingSubMap' || name === 'DescendingSubMap';
    addInterface(cls, classType(isNavigable ? navigableMapClass : mapClass, key, value));
    defineMapMethods(cls, name, key, value, context, {
      ...views,
      entryClass,
      nodeClass,
      mapClass,
      sortedMapClass,
    });
    defineMapEquality(cls, context, mapClass);
    return cls;
  };
  for (const name of ['HashMap', 'LinkedHashMap', 'TreeMap']) defineClass(name);
  const ascendingSubMap = defineClass('AscendingSubMap', 'TreeMap$AscendingSubMap', true);
  const descendingSubMap = defineClass('DescendingSubMap', 'TreeMap$DescendingSubMap', true);
  ascendingSubMap.constructors = [];
  descendingSubMap.constructors = [];
  const createSubMap = (frame: Frame, view: NavigableView): JavaObject =>
    createNavigableView(frame, view.descending ? descendingSubMap : ascendingSubMap, view);
  const treeMapKeySet = defineTreeMapKeySet(context, views, createSubMap);
  const navigableInterfaces = {
    sortedMapClass,
    navigableMapClass,
    navigableSetClass: views.navigableSetClass,
  };
  const keySetOf = (frame: Frame, receiver: Value): JavaObject =>
    cachedView(receiver, 'keySet', () =>
      createTreeMapKeySet(frame, treeMapKeySet, receiver as JavaObject, viewStateOf(receiver))
    );
  const descendingMapOf = (frame: Frame, receiver: Value): JavaObject =>
    cachedView(receiver, 'descendingMap', () => createSubMap(frame, deriveDescendingView(receiver)));
  for (const cls of [registry.classes.get('TreeMap') as ClassInfo, ascendingSubMap, descendingSubMap]) {
    const [key, value] = cls.typeParameters.map((variable): JavaType => ({ kind: 'typeVar', variable }));
    replaceMethod(
      cls,
      addMethod(cls, 'keySet', [], classType(views.setClass, key), false, (frame, receiver) =>
        keySetOf(frame, receiver)
      )
    );
    defineNavigableMapViews(cls, key, value, navigableInterfaces, {
      subMap: createSubMap,
      descendingMap: descendingMapOf,
      keySet: keySetOf,
      descendingKeySet: (frame, receiver) => keySetOf(frame, descendingMapOf(frame, receiver)),
    });
  }
  defineLinkedHashMapOrder(registry.classes.get('LinkedHashMap') as ClassInfo, entryClass, nodeClass);
  defineEnumMap(defineClass('EnumMap'), registry.classes.get('Class') as ClassInfo);
  defineMapEntry(mapClass, entryClass, nodeClass, objectType);
  const immutableMap = defineClass('MapN', 'ImmutableCollections$MapN');
  const collectionsMap = (name: string): ClassInfo =>
    restrictToImmutable(registry, defineClass(name, `Collections$${name}`), name, true);
  return {
    mapClass,
    sortedMapClass,
    navigableMapClass,
    ascendingSubMap,
    descendingSubMap,
    treeMapKeySet,
    immutableMap: restrictToImmutable(registry, immutableMap, 'MapN'),
    emptyMap: collectionsMap('EmptyMap'),
    singletonMap: collectionsMap('SingletonMap'),
  };
}

/** `TreeMap$KeySet`, the live `NavigableSet` view returned by `TreeMap` and sub-map `keySet` / `navigableKeySet`. */
function defineTreeMapKeySet(
  context: Context,
  views: {
    setClass: ClassInfo;
    collectionClass: ClassInfo;
    itrClass: ClassInfo;
    sortedSetClass: ClassInfo;
    navigableSetClass: ClassInfo;
  },
  createSubMap: (frame: Frame, view: NavigableView) => JavaObject
): ClassInfo {
  const cls = context.registry.define('TreeMap$KeySet', context.objectClass, 'java.util');
  context.registry.classes.delete('TreeMap$KeySet');
  cls.name = 'KeySet';
  const [element] = addTypeParameters(cls, ['E'], context.objectType);
  addInterface(cls, classType(views.navigableSetClass, element));
  addMethod(cls, 'size', [], INT, false, (frame, receiver) => orderedEntriesOf(frame, receiver).length);
  addMethod(
    cls,
    'isEmpty',
    [],
    BOOLEAN,
    false,
    (frame, receiver) => firstEntryOf(frame, receiver, false) === undefined
  );
  addMethod(
    cls,
    'contains',
    [context.objectType],
    BOOLEAN,
    false,
    (frame, receiver, [value]) => findEntry(frame, receiver, value) !== undefined
  );
  for (const [name, parameter] of [
    ['add', element],
    ['addAll', classType(views.collectionClass, { kind: 'wildcard', bound: element, isSuper: false })],
  ] as const) {
    addMethod(cls, name, [parameter], BOOLEAN, false, (frame) => throwBuiltin(frame, 'UnsupportedOperationException'));
  }
  addMethod(
    cls,
    'remove',
    [context.objectType],
    BOOLEAN,
    false,
    (frame, receiver, [value]) => removeEntry(frame, receiver, value) !== NO_ENTRY
  );
  addMethod(cls, 'clear', [], VOID, false, (frame, receiver) => {
    clearNavigableView(frame, receiver);
  });
  addMethod(cls, 'iterator', [], { kind: 'class', cls: views.itrClass, args: [element] }, false, (frame, receiver) => {
    const items = keysOf(frame, receiver);
    return createIterator(
      frame,
      views.itrClass,
      receiver as JavaObject,
      () => items,
      (removeFrame, index) => {
        checkModifiable(removeFrame, receiver, true);
        removeEntry(removeFrame, receiver, items[index]);
      },
      true
    );
  });
  addMethod(cls, 'toString', [], context.stringType, false, (frame, receiver) =>
    newString(
      frame,
      `[${keysOf(frame, receiver)
        .map((item) => describe(frame, item, receiver))
        .join(', ')}]`
    )
  );
  defineSetEquality(cls, context, views.setClass);
  defineNavigation(cls, element, false);
  defineNavigableSetViews(
    cls,
    element,
    { sortedSetClass: views.sortedSetClass, navigableSetClass: views.navigableSetClass, itrClass: views.itrClass },
    (frame, _, view) => createTreeMapKeySet(frame, cls, createSubMap(frame, view), view),
    (frame, receiver, key) => {
      checkModifiable(frame, receiver, true);
      removeEntry(frame, receiver, key);
    }
  );
  return cls;
}

function createTreeMapKeySet(frame: Frame, cls: ClassInfo, map: JavaObject, view: NavigableView): JavaObject {
  const keySet = createNavigableView(frame, cls, view);
  keySet.retained = [...(keySet.retained ?? []), map];
  mapViewSources.set(keySet, {
    map,
    store: () => backingStoreOf(map),
    entries: (callFrame) => orderedEntriesOf(callFrame, keySet),
    elementOf: (entry) => entry.key,
    isKeySet: true,
    lookup: 'containsKey',
    remove: (removeFrame, entry) => {
      checkModifiable(removeFrame, map, true);
      removeEntry(removeFrame, keySet, entry.key);
    },
  });
  return keySet;
}

/** The views each map has given, which `keySet`, `values`, and `entrySet` return again, as the JDK's maps do. */
const mapViews = new WeakMap<JavaObject, Map<string, JavaObject>>();

function cachedView(map: Value, kind: string, create: () => JavaObject): JavaObject {
  let views = mapViews.get(map as JavaObject);
  if (!views) {
    views = new Map();
    mapViews.set(map as JavaObject, views);
  }
  let view = views.get(kind);
  if (!view) {
    view = create();
    views.set(kind, view);
  }
  return view;
}

/** A view of a map's keys, values, or entries, which follows the map's changes and removes the entries it loses. */
function mapView(
  frame: Frame,
  map: Value,
  viewClass: ClassInfo,
  elementOf: (entry: HashStore['entries'][number]) => Value,
  { isKeySet = false, lookup, containsEntry }: Pick<MapViewSource, 'isKeySet' | 'lookup' | 'containsEntry'> = {}
): JavaObject {
  const view = frame.runtime.allocateObject(frame, viewClass);
  Object.defineProperty(view, 'modCount', { get: () => (map as JavaObject).modCount, set: () => {} });
  view.retained = [map];
  mapViewSources.set(view, {
    map: map as JavaObject,
    store: () => backingStoreOf(map),
    entries: (callFrame) => orderedEntriesOf(callFrame, map),
    elementOf,
    isKeySet,
    lookup,
    containsEntry,
    remove: (removeFrame, entry) => {
      checkModifiable(removeFrame, map, true);
      removeEntry(removeFrame, map, entry.key);
    },
  });
  return view;
}

/** `EnumMap`, a map of an enum's constants in their order, which its constructors take the enum's class for. */
function defineEnumMap(cls: ClassInfo, classClass: ClassInfo): void {
  uncountedMapClasses.add(cls);
  // Of the constructors every map has, an EnumMap keeps only the one copying another map.
  cls.constructors = cls.constructors.filter((constructor) => constructor.parameterTypes[0]?.kind === 'class');
  const [key] = cls.typeParameters;
  addConstructor(cls, [classType(classClass, { kind: 'typeVar', variable: key })], (_, receiver) =>
    createStore(receiver)
  );
  enumMapClasses.add(cls);
  enumCollectionClasses.add(cls);
}

/** The classes of `EnumMap`, which checks a key's class before it puts the key, whichever method puts it. */
const enumMapClasses = new WeakSet<ClassInfo>();

/**
 * The classes of `EnumSet` and `EnumMap`, whose lookups find no value that is not a constant of their enum, as
 * `EnumMap.isValidKey` decides, without comparing it with the constants they hold.
 */
const enumCollectionClasses = new WeakSet<ClassInfo>();

/** Whether `value` is a constant of the enum whose constants an EnumSet or EnumMap holds, or may hold when empty. */
function isEnumMember(collection: Value, value: Value): boolean {
  if (!(value instanceof JavaObject) || !enumOf(value)) return false;
  const [first] = storeOf(collection).entries;
  return first === undefined || enumOf(first.key as JavaObject) === enumOf(value);
}

/** The enum a constant belongs to, whose subclass a constant with a body is. */
function enumOf(constant: JavaObject): ClassInfo | undefined {
  let cls: ClassInfo | undefined = constant.cls;
  while (cls && cls.superclass?.name !== 'Enum') cls = cls.superclass;
  return cls;
}

/** `EnumSet`, a set of an enum's constants in their order, which only its static methods create. */
function defineEnumSet(context: Context, cls: ClassInfo, collectionClass: ClassInfo): void {
  cls.constructors = [];
  enumCollectionClasses.add(cls);
  const classClass = context.registry.classes.get('Class') as ClassInfo;
  const create = (frame: Frame, values: Iterable<Value>): JavaObject => createEnumSet(frame, cls, values);
  const generic = (
    name: string,
    parameters: (e: JavaType) => JavaType[],
    native: NativeMethod,
    isVarargs = false
  ): void => {
    const variable: TypeVariable = { name: 'E', bounds: [context.objectType] };
    const element: JavaType = { kind: 'typeVar', variable };
    const method = addMethod(cls, name, parameters(element), classType(cls, element), true, native);
    method.typeParameters = [variable];
    method.isVarargs = isVarargs;
  };
  generic(
    'noneOf',
    (e) => [classType(classClass, e)],
    (frame) => create(frame, [])
  );
  generic(
    'allOf',
    (e) => [classType(classClass, e)],
    (frame, _, [type]) => create(frame, constantsOf(frame, type))
  );
  generic(
    'of',
    (e) => [e, { kind: 'array', element: e }],
    (frame, _, [first, rest]) =>
      rest instanceof JavaArray ? create(frame, [first, ...rest.values]) : throwBuiltin(frame, 'NullPointerException'),
    true
  );
  generic(
    'range',
    (e) => [e, e],
    (frame, _, [from, to]) => {
      const constants = constantsOf(frame, classObjectOf((from as JavaObject).cls, classClass));
      const [start, end] = [constants.indexOf(from), constants.indexOf(to)];
      if (start > end)
        throwBuiltin(
          frame,
          'IllegalArgumentException',
          `${stringify(frame, from, context.objectType)} > ${stringify(frame, to, context.objectType)}`
        );
      return create(frame, constants.slice(start, end + 1));
    }
  );
  generic(
    'complementOf',
    (e) => [classType(cls, e)],
    (frame, _, [other]) => {
      const present = keysOf(frame, other);
      const [first] = present;
      if (first === undefined) throwBuiltin(frame, 'IllegalArgumentException', 'Collection is empty');
      const all = constantsOf(frame, classObjectOf((first as JavaObject).cls, classClass));
      return create(
        frame,
        all.filter((constant) => !present.includes(constant))
      );
    }
  );
  generic(
    'copyOf',
    (e) => [classType(collectionClass, e)],
    (frame, _, [source]) => create(frame, itemsOf(frame, source))
  );
}

function createEnumSet(frame: Frame, cls: ClassInfo, values: Iterable<Value>): JavaObject {
  const set = frame.runtime.allocateObject(frame, cls);
  createStore(set);
  for (const value of values) {
    if (value === undefined) throwBuiltin(frame, 'NullPointerException');
    putEntry(frame, set, value, true);
  }
  return set;
}

/** The constants of the enum whose `Class` object is `type`, in their order. */
function constantsOf(frame: Frame, type: Value): Value[] {
  const enumClass = (type as JavaObject | undefined)?.reflected;
  if (!enumClass) return throwBuiltin(frame, 'NullPointerException');
  const values = enumClass.methods.find((method) => method.name === 'values' && method.isStatic);
  if (!values) return throwBuiltin(frame, 'ClassCastException', `${enumClass.binaryName} is not an enum class`);
  return (frame.runtime.invoke(frame, values, undefined, [], undefined) as JavaArray).values;
}

/** The view `entrySet` returns, in which each entry keeps one node, so that reading it again keeps identities. */
function entrySetView(frame: Frame, map: Value, viewClass: ClassInfo, nodeClass: ClassInfo): JavaObject {
  const nodes = new WeakMap<HashStore['entries'][number], JavaObject>();
  const entryClass = nodeClass.interfaces[0] as ClassInfo;
  // As HashMap's and TreeMap's entry sets do, contains looks the entry's key up in the map and compares its value; the
  // restricted maps' entry sets compare the entries one by one, which `undefined` leaves to the view.
  const containsEntry = (lookupFrame: Frame, value: Value): boolean | undefined => {
    if (unmodifiableClasses.has(unwrapped(map as JavaObject).cls)) return undefined;
    if (!(value instanceof JavaObject) || !lookupFrame.runtime.isInstance(value, entryClass)) return false;
    const { runtime } = lookupFrame;
    const key = runtime.invokeVirtual(lookupFrame, entryClass, 'getKey', value, []);
    const found = findEntry(lookupFrame, unwrapped(map as JavaObject), key);
    if (!found) return false;
    return javaEquals(lookupFrame, runtime.invokeVirtual(lookupFrame, entryClass, 'getValue', value, []), found.value);
  };
  return mapView(
    frame,
    map,
    viewClass,
    (entry) => {
      let node = nodes.get(entry);
      if (!node) {
        node = createEntryNode(frame, nodeClass, entry, map as JavaObject);
        nodes.set(entry, node);
      }
      return node;
    },
    { containsEntry }
  );
}

/** `equals` and `hashCode` of a map, which compare and hash its entries as `AbstractMap` does. */
// code-gauge-allow functionCognitiveComplexity -- AbstractMap.equals and hashCode, with the wrapper and access-order cases they need.
function defineMapEquality(cls: ClassInfo, context: Context, mapClass: ClassInfo): void {
  addMethod(cls, 'equals', [context.objectType], BOOLEAN, false, (frame, receiver, [other]) => {
    if (other === receiver) return true;
    // An unmodifiable wrapper compares as its backing map does.
    const map = unwrapped(receiver as JavaObject);
    if (other === map) return true;
    if (!(other instanceof JavaObject) || !hasEntries(other) || !frame.runtime.isInstance(other, mapClass))
      return false;
    const entries = orderedEntriesOf(frame, map);
    const expectedModCount = map.modCount;
    return (
      entries.length === orderedEntriesOf(frame, other).length &&
      // AbstractMap.equals reads each key, in iteration order, through the other map's get, which an access-ordered
      // map records, while its entry iterator fails once a read through a view of the same map reorders it.
      entries.every((entry) => {
        if (map.modCount !== expectedModCount) throwBuiltin(frame, 'ConcurrentModificationException');
        const found = accessedEntry(frame, other, entry.key);
        return found !== undefined && javaEquals(frame, entry.value, found.value);
      })
    );
  });
  addMethod(cls, 'hashCode', [], INT, false, (frame, receiver) => {
    let sum = 0;
    for (const entry of orderedEntriesOf(frame, receiver)) {
      const valueHash = entry.value === undefined ? 0 : javaHash(frame, entry.value);
      sum = toInt32(sum + ((entry.key === undefined ? 0 : javaHash(frame, entry.key)) ^ valueHash));
    }
    return sum;
  });
}

/** `Map.entry`, whose entry holds its own key and value. */
function defineMapEntry(mapClass: ClassInfo, entryClass: ClassInfo, nodeClass: ClassInfo, objectType: JavaType): void {
  const [k, v] = ['K', 'V'].map((name): TypeVariable => ({ name, bounds: [objectType] }));
  const [kType, vType] = [k, v].map((variable): JavaType => ({ kind: 'typeVar', variable }));
  const method = addMethod(
    mapClass,
    'entry',
    [kType, vType],
    classType(entryClass, kType, vType),
    true,
    (frame, _, [key, value]) => {
      if (key === undefined || value === undefined) throwBuiltin(frame, 'NullPointerException');
      return createEntryNode(frame, nodeClass, { key, value });
    }
  );
  method.typeParameters = [k, v];
}

/**
 * Makes a map or set class the class of the collections `Map.of` or `Set.of` return, whose iteration order the JDK
 * randomizes per run.
 */
export function restrictToImmutable(
  registry: Registry,
  cls: ClassInfo,
  name: string,
  changesOnlyOnUse = false
): ClassInfo {
  registry.classes.delete(cls.name);
  unmodifiableClasses.add(cls);
  // ImmutableCollections' sets and maps reject every call at once, and their iterators keep Iterator.remove's
  // default; Collections' reject only a change, and their iterators reject removal without a message.
  if (!changesOnlyOnUse) {
    defaultRemoveClasses.add(cls);
    eagerlyRejectingClasses.add(cls);
    rejectNullLookups(cls, nullLookupMessage);
  }
  cls.name = name;
  cls.constructors = [];
  for (const method of cls.methods) {
    if (!MUTATORS.has(method.name)) continue;
    const mayBeNoOp =
      method.name === 'clear' ||
      method.name === 'addAll' ||
      (method.name === 'remove' && method.parameterTypes[0] !== INT);
    // A call that changes nothing leaves even the modCount its iterators check.
    const unchanged = method.returnType === BOOLEAN ? false : undefined;
    method.native =
      changesOnlyOnUse && mayBeNoOp
        ? (frame, receiver, args) =>
            changesAny(frame, receiver, method.name, args)
              ? throwBuiltin(frame, 'UnsupportedOperationException')
              : unchanged
        : (frame) => throwBuiltin(frame, 'UnsupportedOperationException');
  }
  return cls;
}

/** A map's copy constructor, which fills a table for the entries in the source's order, as `putMapEntries` does. */
function copyMap(frame: Frame, receiver: Value, [source]: Value[]): Value {
  if (!(source instanceof JavaObject)) return throwBuiltin(frame, 'NullPointerException');
  // Like the other builtins, it reads only the builtin maps, which keep a store or a navigable view of one.
  if (!hasEntries(source)) return throwBuiltin(frame, 'UnsupportedOperationException');
  const entries = orderedEntriesOf(frame, source);
  createStore(receiver, entries.length === 0 ? 16 : tableSizeFor(Math.ceil(entries.length / 0.75)));
  // As the JDK's constructor does, the copy asks no `removeEldestEntry` override to evict.
  for (const entry of entries) putEntry(frame, receiver, entry.key, true, entry.value, false, false);
  return undefined;
}

/**
 * The message of a null lookup in a set or map of `Set.of` or `Map.of`: `Set12` and `Map1` compare the argument with
 * `equals`, and a non-empty `MapN` hashes the key it gets; the other lookups require a non-null argument.
 */
function nullLookupMessage(receiver: JavaObject, name: string): string | undefined {
  const size = storeOf(receiver).entries.length;
  const isMap = name !== 'contains';
  if (isMap ? size === 1 : size === 1 || size === 2) return 'Cannot invoke "Object.equals(Object)" because "o" is null';
  if (isMap && size > 0 && (name === 'get' || name === 'getOrDefault')) {
    return 'Cannot invoke "Object.hashCode()" because "pk" is null';
  }
  return undefined;
}

/**
 * Whether `clear`, `remove`, or `addAll` would change a set or map of `Collections`, which, as
 * `AbstractCollection` and `AbstractMap` do, reject only a call that would change them.
 */
function changesAny(frame: Frame, receiver: Value, name: string, [argument]: Value[]): boolean {
  switch (name) {
    case 'clear': {
      return storeOf(receiver).entries.length > 0;
    }
    case 'addAll': {
      return itemsOf(frame, argument).length > 0;
    }
    default: {
      return findEntry(frame, receiver, argument) !== undefined;
    }
  }
}

const MUTATORS = new Set(['put', 'remove', 'putIfAbsent', 'clear', 'putAll', 'add', 'addAll']);

export function mapSignatures(
  key: JavaType,
  value: JavaType,
  context: Context,
  entryClass: ClassInfo,
  { setClass, collectionClass }: { setClass: ClassInfo; collectionClass: ClassInfo }
): [string, JavaType[], JavaType][] {
  const { objectType } = context;
  return [
    ['put', [key, value], value],
    ['get', [objectType], value],
    ['getOrDefault', [objectType, value], value],
    ['containsKey', [objectType], BOOLEAN],
    ['containsValue', [objectType], BOOLEAN],
    ['remove', [objectType], value],
    ['putIfAbsent', [key, value], value],
    ['size', [], INT],
    ['isEmpty', [], BOOLEAN],
    ['clear', [], VOID],
    ['keySet', [], classType(setClass, key)],
    ['values', [], classType(collectionClass, value)],
    ['entrySet', [], classType(setClass, classType(entryClass, key, value))],
  ];
}

/** The maps whose entries the nodes from `entrySet` are, which other nodes, such as `Map.entry`'s, lack. */
export const nodeMaps = new WeakMap<JavaObject, JavaObject>();

/** The entry objects that `entrySet` gives, which write `setValue` through to their map. */
export function defineEntryNode(context: Context, entryClass: ClassInfo): ClassInfo {
  const cls = context.registry.define('Node', context.objectClass, 'java.util');
  context.registry.classes.delete('Node');
  const [key, value] = addTypeParameters(cls, ['K', 'V'], context.objectType);
  addInterface(cls, classType(entryClass, key, value));
  addMethod(cls, 'getKey', [], key, false, (_, receiver) => entryOf(receiver).key);
  addMethod(cls, 'getValue', [], value, false, (_, receiver) => entryOf(receiver).value);
  addMethod(cls, 'setValue', [value], value, false, (frame, receiver, [newValue]) => {
    const map = nodeMaps.get(receiver as JavaObject);
    // Only an entry of a modifiable map can change; `Map.entry` and `TreeMap.firstEntry` give immutable ones.
    if (!map) throwBuiltin(frame, 'UnsupportedOperationException');
    checkModifiable(frame, map, false);
    const entry = entryOf(receiver);
    const previous = entry.value;
    entry.value = newValue;
    return previous;
  });
  addMethod(cls, 'toString', [], context.stringType, false, (frame, receiver) =>
    newString(
      frame,
      `${describe(frame, entryOf(receiver).key, receiver)}=${describe(frame, entryOf(receiver).value, receiver)}`
    )
  );
  // An entry equals any entry with equal key and value, and hashes as `Map.Entry` specifies.
  addMethod(cls, 'equals', [context.objectType], BOOLEAN, false, (frame, receiver, [other]) => {
    if (!frame.runtime.isInstance(other, entryClass)) return false;
    const { key, value } = entryOf(receiver);
    const read = (name: string): Value => frame.runtime.invokeVirtual(frame, entryClass, name, other, []);
    return javaEquals(frame, key, read('getKey')) && javaEquals(frame, value, read('getValue'));
  });
  addMethod(cls, 'hashCode', [], INT, false, (frame, receiver) => {
    const { key, value } = entryOf(receiver);
    return (key === undefined ? 0 : javaHash(frame, key)) ^ (value === undefined ? 0 : javaHash(frame, value));
  });
  linkOverrides(cls);
  return cls;
}

export const nodeEntries = new WeakMap<JavaObject, { key: Value; value: Value }>();

/**
 * A `Map.Entry` object of `entry`, a map's live entry when `map` is given; it shows its key and value to the
 * reachability walk, which cannot see into `nodeEntries`.
 */
export function createEntryNode(
  frame: Frame,
  nodeClass: ClassInfo,
  entry: { key: Value; value: Value },
  map?: JavaObject
): JavaObject {
  const node = frame.runtime.allocateObject(frame, nodeClass);
  nodeEntries.set(node, entry);
  if (map) nodeMaps.set(node, map);
  Object.defineProperty(node, 'elements', { get: () => [entry.key, entry.value] });
  return node;
}

// code-gauge-allow functionNcss -- One registration per builtin method, each a small native.
// code-gauge-allow functionCognitiveComplexity -- One registration per builtin method, each a small native.
export function defineMapMethods(
  cls: ClassInfo,
  name: string,
  key: JavaType,
  value: JavaType,
  context: Context,
  views: {
    snapshotSet: ClassInfo;
    snapshotCollection: ClassInfo;
    nodeClass: ClassInfo;
    entryClass: ClassInfo;
    mapClass: ClassInfo;
    sortedMapClass: ClassInfo;
    setClass: ClassInfo;
    collectionClass: ClassInfo;
  }
): void {
  const { objectType } = context;
  addConstructor(cls, [], (_, receiver) => createStore(receiver));
  if (name === 'TreeMap' || name === 'AscendingSubMap' || name === 'DescendingSubMap') {
    if (name === 'TreeMap') addTreeMapConstructors(cls, key, value, views.sortedMapClass);
    defineNavigation(cls, key, true);
    defineEntryNavigation(cls, key, classType(views.entryClass, key, value), views.nodeClass);
  } else {
    addConstructor(cls, [INT], (_, receiver, [capacity]) => createStore(receiver, tableSizeFor(capacity as number)));
  }
  addConstructor(
    cls,
    [
      classType(
        views.mapClass,
        { kind: 'wildcard', bound: key, isSuper: false },
        { kind: 'wildcard', bound: value, isSuper: false }
      ),
    ],
    copyMap
  );
  addMethod(cls, 'put', [key, value], value, false, (frame, receiver, [keyValue, newValue]) => {
    const previous = putEntry(frame, receiver, keyValue, false, newValue);
    return previous === NO_ENTRY ? undefined : previous;
  });
  addMethod(cls, 'putIfAbsent', [key, value], value, false, (frame, receiver, [keyValue, newValue]) => {
    const entry = accessedEntry(frame, receiver, keyValue);
    if (entry && entry.value !== undefined) return entry.value;
    if (entry) entry.value = newValue;
    else putEntry(frame, receiver, keyValue, false, newValue);
    return;
  });
  addMethod(
    cls,
    'get',
    [objectType],
    value,
    false,
    (frame, receiver, [keyValue]) => accessedEntry(frame, receiver, keyValue)?.value
  );
  addMethod(cls, 'getOrDefault', [objectType, value], value, false, (frame, receiver, [keyValue, fallback]) => {
    const entry = accessedEntry(frame, receiver, keyValue);
    return entry ? entry.value : fallback;
  });
  addMethod(
    cls,
    'containsKey',
    [objectType],
    BOOLEAN,
    false,
    (frame, receiver, [keyValue]) => findEntry(frame, receiver, keyValue) !== undefined
  );
  addMethod(cls, 'containsValue', [objectType], BOOLEAN, false, (frame, receiver, [target]) =>
    orderedEntriesOf(frame, receiver).some((entry) => javaEquals(frame, target, entry.value))
  );
  addMethod(cls, 'remove', [objectType], value, false, (frame, receiver, [keyValue]) => {
    const removed = removeEntry(frame, receiver, keyValue);
    return removed === NO_ENTRY ? undefined : removed;
  });
  addMethod(cls, 'size', [], INT, false, (frame, receiver) =>
    navigableViews.has(receiver as JavaObject)
      ? orderedEntriesOf(frame, receiver).length
      : storeOf(receiver).entries.length
  );
  addMethod(cls, 'isEmpty', [], BOOLEAN, false, (frame, receiver) =>
    navigableViews.has(receiver as JavaObject)
      ? firstEntryOf(frame, receiver, false) === undefined
      : storeOf(receiver).entries.length === 0
  );
  addMethod(cls, 'clear', [], VOID, false, (frame, receiver) => {
    clearNavigableView(frame, receiver);
  });
  addMethod(cls, 'keySet', [], classType(views.setClass, key), false, (frame, receiver) =>
    cachedView(receiver, 'keySet', () =>
      mapView(frame, receiver, views.snapshotSet, (entry) => entry.key, { isKeySet: true, lookup: 'containsKey' })
    )
  );
  addMethod(cls, 'values', [], classType(views.collectionClass, value), false, (frame, receiver) =>
    cachedView(receiver, 'values', () =>
      mapView(frame, receiver, views.snapshotCollection, (entry) => entry.value, { lookup: 'containsValue' })
    )
  );
  addMethod(
    cls,
    'entrySet',
    [],
    classType(views.setClass, classType(views.entryClass, key, value)),
    false,
    (frame, receiver) =>
      cachedView(receiver, 'entrySet', () => entrySetView(frame, receiver, views.snapshotSet, views.nodeClass))
  );
  addMethod(cls, 'toString', [], context.stringType, false, (frame, receiver) =>
    newString(
      frame,
      `{${orderedEntriesOf(frame, receiver)
        .map((entry) => `${describe(frame, entry.key, receiver)}=${describe(frame, entry.value, receiver)}`)
        .join(', ')}}`
    )
  );
  linkOverrides(cls);
}

function addTreeMapConstructors(cls: ClassInfo, key: JavaType, value: JavaType, sortedMapClass: ClassInfo): void {
  addSortedConstructor(cls, key);
  addConstructor(
    cls,
    [classType(sortedMapClass, key, { kind: 'wildcard', bound: value, isSuper: false })],
    (frame, receiver, [source]) => {
      if (!(source instanceof JavaObject)) return throwBuiltin(frame, 'NullPointerException');
      if (!hasEntries(source)) return throwBuiltin(frame, 'UnsupportedOperationException');
      const comparator = frame.runtime.invokeVirtual(frame, sortedMapClass, 'comparator', source, []);
      createStore(receiver, 16, comparator);
      for (const entry of orderedEntriesOf(frame, source)) {
        putEntry(frame, receiver, entry.key, true, entry.value, false, false);
      }
      return;
    }
  );
}

export const NO_ENTRY = Symbol('noEntry');

/** `TreeMap(Comparator)` and `TreeSet(Comparator)`, which order the keys with the comparator. */
export function addSortedConstructor(cls: ClassInfo, key: JavaType): void {
  addConstructor(cls, [comparatorSuperType(key)], (_, receiver, [comparator]) => createStore(receiver, 16, comparator));
}

export { lazyComparator } from './builtinNavigable';

/** Points the sorted collections' constructors and `comparator()` methods at the real `Comparator` interface. */
export function linkComparator(collections: { sortedClasses: ClassInfo[] }, comparatorClass: ClassInfo): void {
  linkSortedComparators(collections.sortedClasses, comparatorClass);
}

/** The navigation methods of `TreeMap` (on keys) and `TreeSet`: the first and last keys and the nearest ones. */
export function defineNavigation(cls: ClassInfo, key: JavaType, isMap: boolean): void {
  const suffix = isMap ? 'Key' : '';
  for (const [name, isFirst] of [
    ['first', true],
    ['last', false],
  ] as const) {
    addMethod(cls, `${name}${suffix}`, [], key, false, (frame, receiver) => {
      const entry = firstEntryOf(frame, receiver, !isFirst);
      if (!entry) throwBuiltin(frame, 'NoSuchElementException');
      return entry.key;
    });
  }
  for (const name of ['floor', 'lower', 'ceiling', 'higher'] as const) {
    addMethod(
      cls,
      `${name}${suffix}`,
      [key],
      key,
      false,
      (frame, receiver, [target]) => nearestEntryOf(frame, receiver, target, name)?.key
    );
  }
  if (isMap) return;
  for (const [name, isFirst] of [
    ['pollFirst', true],
    ['pollLast', false],
  ] as const) {
    addMethod(cls, name, [], key, false, (frame, receiver) => {
      const entry = firstEntryOf(frame, receiver, !isFirst);
      if (!entry) return;
      const owner = backingOf(receiver as JavaObject);
      storeOf(owner).remove(entry);
      touch(owner);
      return entry.key;
    });
  }
}

/** `TreeMap`'s methods that find an entry by its key's order, which return a snapshot of the entry. */
function defineEntryNavigation(cls: ClassInfo, key: JavaType, entryType: JavaType, nodeClass: ClassInfo): void {
  const snapshot = (frame: Frame, entry: { key: Value; value: Value } | undefined): Value => {
    if (!entry) return undefined;
    return createEntryNode(frame, nodeClass, { key: entry.key, value: entry.value });
  };
  for (const [name, isFirst, removes] of [
    ['firstEntry', true, false],
    ['lastEntry', false, false],
    ['pollFirstEntry', true, true],
    ['pollLastEntry', false, true],
  ] as const) {
    addMethod(cls, name, [], entryType, false, (frame, receiver) => {
      const entry = firstEntryOf(frame, receiver, !isFirst);
      if (entry && removes) {
        const owner = backingOf(receiver as JavaObject);
        storeOf(owner).remove(entry);
        touch(owner);
      }
      return snapshot(frame, entry);
    });
  }
  for (const name of ['floor', 'lower', 'ceiling', 'higher'] as const) {
    addMethod(cls, `${name}Entry`, [key], entryType, false, (frame, receiver, [target]) =>
      snapshot(frame, nearestEntryOf(frame, receiver, target, name))
    );
  }
}

/** The order each hash-based class iterates in. */
export const STORE_ORDERS: Record<string, HashStore['order']> = {
  HashMap: 'hash',
  HashSet: 'hash',
  LinkedHashMap: 'insertion',
  LinkedHashSet: 'insertion',
  TreeMap: 'sorted',
  TreeSet: 'sorted',
  // Enum constants compare by their ordinals, the order these iterate in.
  EnumMap: 'sorted',
  EnumSet: 'sorted',
};

/** The order of the builtin map or set class that `cls` is or extends, as a program's subclass of `TreeMap` keeps. */
function storeOrderOf(cls: ClassInfo): HashStore['order'] {
  let builtin: ClassInfo | undefined = cls;
  while (builtin && !builtin.isBuiltin) builtin = builtin.superclass;
  return (builtin && STORE_ORDERS[builtin.name]) ?? 'hash';
}

/** Gives a new map or set its entries, which a sorted one compares with `comparator` or in natural order. */
export function createStore(receiver: Value, capacity = 16, comparator?: Value): Value {
  const object = receiver as JavaObject;
  const store = new HashStore();
  store.capacity = capacity;
  store.order = storeOrderOf(object.cls);
  if (store.order === 'sorted') {
    store.comparator = comparator;
    if (comparator !== undefined) object.retained = [...(object.retained ?? []), comparator];
    store.compare =
      comparator === undefined
        ? compareNatural
        : (frame, a, b) =>
            callFunction(frame, frame.runtime.builtins.functions.comparatorClass, comparator, [a, b]) as number;
  }
  object.store = store;
  object.modCount = 0;
  return undefined;
}

export function keysOf(frame: Frame, receiver: Value): Value[] {
  return orderedEntriesOf(frame, receiver).map((entry) => entry.key);
}

export function entryOf(receiver: Value): { key: Value; value: Value } {
  return nodeEntries.get(receiver as JavaObject) as { key: Value; value: Value };
}

export function storeOf(receiver: Value): HashStore {
  return (receiver as JavaObject).store as HashStore;
}

export function findEntry(frame: Frame, receiver: Value, key: Value): HashStore['entries'][number] | undefined {
  const view = navigableViews.get(receiver as JavaObject);
  if (view) {
    if (!inRange(frame, view, key, true)) return undefined;
    return findEntry(frame, view.backing, key);
  }
  if (enumCollectionClasses.has(builtinClassOf((receiver as JavaObject).cls)) && !isEnumMember(receiver, key))
    return undefined;
  const store = storeOf(receiver);
  if (store.compare) {
    if (store.comparator === undefined && key === undefined) throwBuiltin(frame, 'NullPointerException');
    const { index, isFound } = store.positionOf(frame, key);
    return isFound ? store.entries[index] : undefined;
  }
  const hash = javaHash(frame, key);
  return store.withHash(hash).find((entry) => javaEquals(frame, key, entry.key));
}

/** Adds or replaces an entry, returning the value it replaced or `NO_ENTRY`; a set keeps an existing entry. */
// code-gauge-allow functionParameterCount -- Each flag is a distinct JDK put path (sets, bucket heads, eviction), passed by its callers.
export function putEntry(
  frame: Frame,
  receiver: Value,
  key: Value,
  keepsExisting: boolean,
  value?: Value,
  atBucketHead = false,
  evicts = true
): Value | typeof NO_ENTRY {
  const view = navigableViews.get(receiver as JavaObject);
  if (view) {
    checkInRange(frame, receiver, key);
    return putEntry(frame, view.backing, key, keepsExisting, value, atBucketHead, evicts);
  }
  if (key === undefined && enumMapClasses.has(builtinClassOf((receiver as JavaObject).cls))) {
    throwBuiltin(frame, 'NullPointerException', 'Cannot invoke "Object.getClass()" because "key" is null');
  }
  const store = storeOf(receiver);
  // Comparing a key with itself rejects null and keys that are not comparable, even in an empty map.
  if (store.compare && store.entries.length === 0) store.compare(frame, key, key);
  const position = store.compare ? store.positionOf(frame, key) : undefined;
  const entry = position
    ? position.isFound
      ? store.entries[position.index]
      : undefined
    : findEntry(frame, receiver, key);
  if (entry) {
    const previous = entry.value;
    if (!keepsExisting) entry.value = value;
    recordAccess(receiver, entry);
    return previous;
  }
  frame.runtime.allocateArray(frame, 2);
  insertNewEntry(frame, store, position, key, value, atBucketHead);
  touch(receiver);
  if (evicts) evictionOf((receiver as JavaObject).cls)?.(frame, receiver as JavaObject);
  return NO_ENTRY;
}

function insertNewEntry(
  frame: Frame,
  store: HashStore,
  position: { index: number; isFound: boolean } | undefined,
  key: Value,
  value: Value,
  atBucketHead: boolean
): void {
  if (position) store.insertAt(position.index, { key, value, hash: 0 });
  else if (atBucketHead) store.addAtBucketHead({ key, value, hash: javaHash(frame, key) });
  else store.add({ key, value, hash: javaHash(frame, key) });
}

export function removeEntry(frame: Frame, receiver: Value, key: Value): Value | typeof NO_ENTRY {
  const view = navigableViews.get(receiver as JavaObject);
  if (view) {
    if (!inRange(frame, view, key, true)) return NO_ENTRY;
    return removeEntry(frame, view.backing, key);
  }
  const entry = findEntry(frame, receiver, key);
  if (!entry) return NO_ENTRY;
  const store = storeOf(receiver);
  store.remove(entry);
  touch(receiver);
  return entry.value;
}

/** The capacity Java's hash tables round a requested capacity up to: the next power of two. */
export function tableSizeFor(capacity: number): number {
  let size = 1;
  while (size < capacity) size *= 2;
  return Math.max(size, 1);
}
