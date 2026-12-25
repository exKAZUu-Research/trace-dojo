import { Binder } from './binder';
import { libraryRoot, libraryScope, localeOptionsTree, markUnsupported } from './library';
import { Scope, Sym } from './scopes';

export interface LibraryBinders {
  library: Binder;
  localeOptions: Binder;
}

let shared: { binders: LibraryBinders; restore: () => void } | undefined;

/**
 * Runs `use` with the names the library declares, and undoes what it does to them. Every program shares them, because
 * binding the library takes longer than checking a typical program, so `use` must not check another program.
 */
export function withLibraryBinders<T>(use: (binders: LibraryBinders) => T): T {
  shared ??= bindLibrary();
  try {
    return use(shared.binders);
  } finally {
    shared.restore();
  }
}

function bindLibrary(): { binders: LibraryBinders; restore: () => void } {
  const library = new Binder(libraryRoot, libraryScope(), { deferLibraryTypes: true });
  const localeOptions = new Binder(localeOptionsTree.rootNode, library.moduleScope);
  markUnsupported(library.moduleScope);
  const binders = { library, localeOptions };
  return { binders, restore: captureState(binders) };
}

// code-gauge-allow functionCognitiveComplexity -- Records each kind of container in one walk of the bindings.
// code-gauge-allow functionNcss -- Records each kind of container in one walk of the bindings.
/** Records everything reachable from `root` that checking a program may change, and returns what undoes the changes. */
function captureState(root: object): () => void {
  const maps: { map: Map<unknown, unknown>; entries: [unknown, unknown][] }[] = [];
  const sets: { set: Set<unknown>; items: unknown[] }[] = [];
  const arrays: { array: unknown[]; items: unknown[] }[] = [];
  const objects: { object: Record<string, unknown>; names: string[]; values: unknown[] }[] = [];
  const seen = new Set<object>();
  const pending: unknown[] = [root];
  while (pending.length > 0) {
    const value = pending.pop();
    if (!isMutableState(value) || seen.has(value)) continue;
    seen.add(value);
    if (value instanceof Map) {
      const entries = [...value];
      for (const [, item] of entries) pending.push(item);
      maps.push({ map: value, entries });
    } else if (value instanceof Set) {
      const items = [...value];
      pending.push(...items);
      sets.push({ set: value, items });
    } else if (Array.isArray(value)) {
      const items = [...value];
      pending.push(...items);
      arrays.push({ array: value, items });
    } else {
      const values = Object.values(value);
      pending.push(...values);
      objects.push({ object: value as Record<string, unknown>, names: Object.keys(value), values });
    }
  }
  return () => {
    for (const { map, entries } of maps) restoreMap(map, entries);
    for (const { set, items } of sets) restoreSet(set, items);
    for (const { array, items } of arrays) restoreArray(array, items);
    for (const { object, names, values } of objects) restoreFields(object, names, values);
  };
}

/** Whether `value` holds bindings rather than a syntax node or a primitive value. */
function isMutableState(value: unknown): value is object {
  if (typeof value !== 'object' || value === null) return false;
  return (
    value instanceof Binder ||
    value instanceof Scope ||
    value instanceof Sym ||
    value instanceof Map ||
    value instanceof Set ||
    Array.isArray(value) ||
    Object.getPrototypeOf(value) === Object.prototype
  );
}

function restoreFields(object: Record<string, unknown>, names: string[], values: unknown[]): void {
  for (let index = 0; index < names.length; index++)
    if (object[names[index]] !== values[index]) object[names[index]] = values[index];
  const currentNames = Object.keys(object);
  if (currentNames.length === names.length) return;
  // An optional field has no property until it is set when the compiler does not define class fields.
  for (const name of currentNames) if (!names.includes(name)) object[name] = undefined;
}

function restoreArray(array: unknown[], items: unknown[]): void {
  if (array.length === 0 && items.length === 0) return;
  array.length = items.length;
  for (let index = 0; index < items.length; index++) array[index] = items[index];
}

function restoreMap(map: Map<unknown, unknown>, entries: [unknown, unknown][]): void {
  if (map.size === 0 && entries.length === 0) return;
  let index = 0;
  let isChanged = map.size !== entries.length;
  if (!isChanged) {
    for (const [key, value] of map) {
      const entry = entries[index++];
      if (entry[0] === key && entry[1] === value) continue;
      isChanged = true;
      break;
    }
  }
  if (!isChanged) return;
  map.clear();
  for (const [key, value] of entries) map.set(key, value);
}

function restoreSet(set: Set<unknown>, items: unknown[]): void {
  if (set.size === 0 && items.length === 0) return;
  let index = 0;
  let isChanged = set.size !== items.length;
  if (!isChanged) for (const item of set) isChanged ||= item !== items[index++];
  if (!isChanged) return;
  set.clear();
  for (const item of items) set.add(item);
}
