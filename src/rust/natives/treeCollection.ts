import { dropInTurn } from '../drops';
import { compareValues, valuesUnequal } from '../ops';
import { dropEach, isProgramPanic, MOVED } from '../runtime';
import type { Type } from '../types';
import { DONE, MapValue, type Next, SetValue, type Value } from '../values';
import { lessByPartialOrd, sortSlice } from './sorting';
import type { NativeContext } from './support';

export function collectTree(ctx: NativeContext, next: () => Next, target: Type & { kind: 'adt' }, item: Type): Value {
  const [keyType] = target.args;
  const tree = target.def.builtin === 'BTreeSet' ? new SetValue(true) : new MapValue(true);
  const keyOf = tree instanceof SetValue ? (item: Value) => item : (pair: Value) => (pair as Value[])[0];
  const less =
    tree instanceof SetValue
      ? lessByPartialOrd(keyType)
      : (a: Value, b: Value) => (compareValues(keyType, keyOf(a), keyOf(b)) ?? 0) < 0;
  let owned: Value[] = [];
  const roots: Value[] = [owned, tree];
  ctx.runtime.withRoots(roots, () => {
    try {
      bufferItems(ctx, next, owned);
      // Sorting may overwrite a slot before calling a comparison that panics.
      const sorted = [...owned];
      sortSlice(ctx, sorted, true, less, item);
      roots[0] = sorted;
      owned = sorted;
      appendUnique(ctx, tree, owned, item, keyType, keyOf);
    } catch (error) {
      if (isProgramPanic(error)) {
        ctx.runtime.noteLeaving(error);
        dropInTurn(ctx.frame, [
          () => dropEach(owned, (value) => ctx.interp.dropper.drop(value, item), ctx.frame),
          () => ctx.interp.dropper.drop(tree, target),
        ]);
      }
      throw error;
    }
  });
  return tree;
}

function bufferItems(ctx: NativeContext, next: () => Next, owned: Value[]): void {
  for (;;) {
    ctx.runtime.spend();
    const value = next();
    if (value === DONE) return;
    ctx.runtime.allocate(1);
    owned.push(value);
  }
}

function appendUnique(
  ctx: NativeContext,
  tree: SetValue | MapValue,
  owned: Value[],
  item: Type,
  keyType: Type,
  keyOf: (value: Value) => Value
): void {
  for (const [index, value] of owned.entries()) {
    const keep = index + 1 === owned.length || valuesUnequal(keyType, keyOf(value), keyOf(owned[index + 1]));
    owned[index] = MOVED;
    if (!keep) ctx.runtime.withRoots([value], () => ctx.interp.dropper.drop(value, item));
    else if (tree instanceof SetValue) tree.entries.appendOrdered(value);
    else tree.entries.appendOrdered(value as [Value, Value]);
  }
}
