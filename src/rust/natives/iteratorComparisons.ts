import { comparePartialValues, compareValues, testPartialOrder, valuesEqual } from '../ops';
import { MOVED } from '../runtime';
import type { Type } from '../types';
import { CellPlace, DONE, type IterValue, type Next, type Value } from '../values';
import { nextOf } from './iterators';
import { type NativeContext, onPanic } from './support';

export function compareIterators(
  ctx: NativeContext,
  left: IterValue,
  right: IterValue,
  rhs: Type,
  mode: 'eq' | 'cmp' | 'partial'
): number | undefined {
  const lhs = ctx.typeArgs[0];
  return using(
    ctx,
    right,
    () => ctx.interp.dropper.dropRest(right),
    () => {
      for (;;) {
        ctx.runtime.spend();
        const order = withItem(ctx, nextOf(left), lhs, (x) =>
          withItem(ctx, nextOf(right), rhs, (y) => compareItems(mode, lhs, rhs, x, y))
        );
        if (order === 'end') return 0;
        if (order !== 0) return order;
      }
    }
  );
}

function compareItems(
  mode: 'eq' | 'cmp' | 'partial',
  lhs: Type,
  rhs: Type,
  x: Next,
  y: Next
): number | 'end' | undefined {
  if (x === DONE) return y === DONE ? 'end' : -1;
  if (y === DONE) return 1;
  if (mode === 'eq') return valuesEqual(lhs, x, y, rhs) ? 0 : 1;
  return mode === 'cmp' ? compareValues(lhs, x, y) : comparePartialValues(lhs, x, y, rhs);
}

export function itemsSorted(ctx: NativeContext, iter: IterValue): boolean {
  const type = ctx.typeArgs[0];
  const first = nextOf(iter);
  if (first === DONE) return true;
  const previous = new CellPlace(first);
  return using(
    ctx,
    previous,
    () => ctx.interp.dropper.drop(previous.value, type),
    () => {
      for (;;) {
        ctx.runtime.spend();
        const item = nextOf(iter);
        if (item === DONE) return true;
        const next = new CellPlace(item);
        const ordered = using(
          ctx,
          next,
          () => ctx.interp.dropper.drop(next.value, type),
          () => {
            if (!testPartialOrder('le', type, previous.value, item)) return false;
            const old = previous.value;
            previous.value = item;
            next.value = MOVED;
            ctx.interp.dropper.drop(old, type);
            return true;
          }
        );
        if (!ordered) return false;
      }
    }
  );
}

function withItem<R>(ctx: NativeContext, item: Next, type: Type, run: (item: Next) => R): R {
  return item === DONE
    ? run(DONE)
    : using(
        ctx,
        item,
        () => ctx.interp.dropper.drop(item, type),
        () => run(item)
      );
}

function using<R>(ctx: NativeContext, root: Value, release: () => void, run: () => R): R {
  return ctx.runtime.withRoots([root], () => {
    const result = onPanic(ctx, run, release);
    release();
    return result;
  });
}
