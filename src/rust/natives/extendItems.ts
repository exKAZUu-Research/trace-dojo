import { DONE, type IterValue, UNIT_VALUE, type Value } from '../values';
import { nextForFold } from './iterators';
import type { NativeContext } from './support';

export function extendItems(
  ctx: NativeContext,
  iterator: IterValue,
  prepare: () => (item: Value) => void,
  next = nextForFold
): Value {
  return ctx.runtime.withRoots([iterator], () =>
    ctx.runtime.withCleanup(
      () => {
        const insert = prepare();
        for (;;) {
          ctx.runtime.spend();
          const item = next(iterator);
          if (item === DONE) return UNIT_VALUE;
          ctx.runtime.withRoots([item], () => insert(item));
        }
      },
      () => ctx.interp.dropper.dropRest(iterator)
    )
  );
}
