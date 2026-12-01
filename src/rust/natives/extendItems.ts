import { isProgramPanic } from '../runtime';
import { DONE, type IterValue, UNIT_VALUE, type Value } from '../values';
import { nextForFold } from './iterators';
import type { NativeContext } from './support';

export function extendItems(
  ctx: NativeContext,
  iterator: IterValue,
  insert: (item: Value) => void,
  next = nextForFold
): Value {
  try {
    for (;;) {
      ctx.runtime.spend();
      const item = next(iterator);
      if (item === DONE) break;
      ctx.runtime.withRoots([item], () => insert(item));
    }
  } catch (error) {
    if (isProgramPanic(error)) {
      ctx.runtime.noteLeaving(error);
      ctx.interp.dropper.dropRest(iterator);
    }
    throw error;
  }
  ctx.interp.dropper.dropRest(iterator);
  return UNIT_VALUE;
}
