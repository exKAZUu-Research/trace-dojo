import type { DictEntry } from './dictStore';
import { referencesOf } from './garbageCollection';
import { currentRuntime } from './runtimeContext';
import { newTuple, None } from './types';
import { PyDict, PyList, PyObject, PyTuple, type PyValue } from './values';

/**
 * The tuple an iterator over a dict's items keeps, which decides when the objects in it are freed: CPython reuses it for
 * the next item unless the program holds it. A new tuple takes its place here instead of a changed one, so that a
 * holder the check misses still sees its own item.
 */
export class DictItemTuple {
  private tuple = newTuple([None, None]);
  private checking = false;

  constructor() {
    currentRuntime().finalizer.locals.bornItemTuple(this.tuple);
  }

  holds(): PyTuple[] {
    return this.checking ? [] : [this.tuple];
  }

  item(entry: DictEntry): PyTuple {
    const runtime = currentRuntime();
    let shared: boolean;
    this.checking = true;
    try {
      const locals = runtime.finalizer.locals;
      shared =
        runtime.heldByNative().some((root) => directlyHolds(root, this.tuple)) ||
        (locals.canLocateItemTuple(this.tuple)
          ? locals.aliveAmong([this.tuple], runtime.heldByNative()).has(this.tuple)
          : runtime.reachableObjects([], new Set([this.tuple])).has(this.tuple));
    } finally {
      this.checking = false;
    }
    if (shared) return newTuple([entry.key, entry.value]);
    const dropped = this.tuple;
    const { locals } = runtime.finalizer;
    this.tuple = newTuple([entry.key, entry.value]);
    locals.bornItemTuple(this.tuple, dropped);
    locals.own(entry.key, this.tuple);
    locals.own(entry.value, this.tuple);
    runtime.finalizer.release([dropped], [this.tuple]);
    return this.tuple;
  }
}

export function dictItemValue(entry: DictEntry, view: 'keys' | 'values' | 'items'): PyValue {
  if (view === 'keys') return entry.key;
  if (view === 'values') return entry.value;
  return newTuple([entry.key, entry.value]);
}

function directlyHolds(root: unknown, tuple: PyTuple): boolean {
  if (root === tuple) return true;
  if (Array.isArray(root)) return root.includes(tuple);
  if (root instanceof PyList || root instanceof PyTuple) return root.items.includes(tuple);
  if (root instanceof PyDict)
    return root.store.liveEntries().some((entry) => entry.key === tuple || entry.value === tuple);
  return root instanceof PyObject && referencesOf(root).includes(tuple);
}
