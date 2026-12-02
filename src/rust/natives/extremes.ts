import { compareValues } from '../ops';
import { dropEach, isProgramPanic } from '../runtime';
import type { Type } from '../types';
import { DONE, type IterValue, type Value } from '../values';
import { foldingView, nextOf } from './iterators';
import { call, type NativeContext, none, some } from './support';

interface KeySelector {
  fn: Value;
  type: Type;
}

/** Rust compares the best so far with each next element. On equality max keeps the next and min keeps the first. */
export function extreme(
  ctx: NativeContext,
  iter: IterValue,
  compare: (a: Value, b: Value) => number,
  sign: 1 | -1,
  key?: KeySelector
): Value {
  const first = nextOf(iter);
  if (first === DONE) return none(ctx);
  const candidates: [Value[], Value[]] = [[first], []];
  return ctx.runtime.withRoots(candidates, () => {
    try {
      return selectExtreme(ctx, iter, candidates, compare, sign, key);
    } catch (error) {
      if (isProgramPanic(error)) {
        ctx.runtime.noteLeaving(error);
        dropEach(candidates.toReversed(), (candidate) => dropCandidate(ctx, candidate, key), ctx.frame);
      }
      throw error;
    }
  });
}

function selectExtreme(
  ctx: NativeContext,
  iter: IterValue,
  candidates: [Value[], Value[]],
  compare: (a: Value, b: Value) => number,
  sign: 1 | -1,
  key?: KeySelector
): Value {
  const index = key ? 1 : 0;
  appendKey(ctx, candidates[0], key);
  const rest = foldingView(iter);
  for (;;) {
    ctx.runtime.spend();
    const item = nextOf(rest);
    if (item === DONE) break;
    const [best, current] = candidates;
    current.push(item);
    appendKey(ctx, current, key);
    const order = compare(best[index], current[index]);
    if (sign === 1 ? order <= 0 : order > 0) {
      candidates[0] = current;
      candidates[1] = best;
    }
    dropCandidate(ctx, candidates[1], key);
  }
  const [best] = candidates;
  if (key) ctx.interp.dropper.drop(best.pop(), key.type);
  return some(ctx, best.pop());
}

function appendKey(ctx: NativeContext, candidate: Value[], key?: KeySelector): void {
  if (key) candidate.push(call(ctx, key.fn, [candidate[0]]));
}

function dropCandidate(ctx: NativeContext, candidate: Value[], key?: KeySelector): void {
  if (key && candidate.length === 2) ctx.interp.dropper.drop(candidate.pop(), key.type);
  if (candidate.length > 0) ctx.interp.dropper.drop(candidate.pop(), ctx.typeArgs[0]);
}

export function extremeByKey(ctx: NativeContext, iter: IterValue, f: Value, keyType: Type, sign: 1 | -1): Value {
  return extreme(ctx, iter, (a, b) => compareValues(keyType, a, b) ?? 0, sign, { fn: f, type: keyType });
}
