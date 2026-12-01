import { isProgramPanic } from '../runtime';
import type { Type } from '../types';
import type { MapValue, SetValue, Value } from '../values';
import type { NativeContext } from './support';

export function insertEntry(
  ctx: NativeContext,
  map: MapValue,
  k: Value,
  v: Value,
  types = ctx.typeArgs
): { value: Value } | undefined {
  const { dropper } = ctx.interp;
  let existing: [Value, Value];
  try {
    const key = map.entries.key(types[0], k);
    const found = map.entries.get(key);
    if (!found) {
      ctx.runtime.allocate(2);
      map.entries.set(key, [k, v]);
      return;
    }
    existing = found;
  } catch (error) {
    if (isProgramPanic(error)) dropper.drop([k, v], { kind: 'tuple', elems: types.slice(0, 2) });
    throw error;
  }
  const old = existing[1];
  existing[1] = v;
  try {
    ctx.runtime.withRoots([old], () => dropper.drop(k, types[0]));
  } catch (error) {
    if (isProgramPanic(error)) dropper.drop(old, types[1]);
    throw error;
  }
  return { value: old };
}

export function insertSetMember(ctx: NativeContext, set: SetValue, item: Value, type: Type): boolean {
  try {
    const key = set.entries.key(type, item);
    if (!set.entries.has(key)) {
      ctx.runtime.allocate(1);
      set.entries.set(key, item);
      return true;
    }
  } catch (error) {
    if (isProgramPanic(error)) ctx.interp.dropper.drop(item, type);
    throw error;
  }
  ctx.interp.dropper.drop(item, type);
  return false;
}
