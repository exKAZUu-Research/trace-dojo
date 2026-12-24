import { pushAll } from '../arrays';
// code-gauge-allow-file fileNcss -- The iterators of itertools and their shared helpers belong together.
import { pyRepr } from '../conversions';
import { builtin, method } from '../define';
import { registerModule } from '../modules';
import { argument, checkArgs } from '../nativeArgs';
import { toIndex } from '../numbers';
import { callValue, isTruthy, iterateHeld, type NextFunction, toArray } from '../objects';
import { binaryOp, equals } from '../operators';
import { currentRuntime } from '../runtimeContext';
import { newGenericAlias } from '../typeHints';
import { defineIteratorClass } from '../typeObject';
import { builtinClass, nativeFunction, newTuple, None, typeError, valueError } from '../types';
import { DONE, type Kwargs, type PyBuiltinFunction, type PyClass, PyError, PyIterator, type PyValue } from '../values';

const classes = new Map<string, PyClass>();

function iteratorOf(name: string, next: NextFunction, holds: () => Iterable<unknown>): PyIterator {
  return new PyIterator(iteratorType(name), next, holds);
}

/** An itertools iterator whose repr shows its state, as count's and repeat's do. */
function describedIterator(
  name: string,
  next: NextFunction,
  holds: () => Iterable<unknown>,
  describe: () => string
): PyIterator {
  const iterator = iteratorOf(name, next, holds);
  STATE_REPRS.set(iterator, describe);
  return iterator;
}

/** The reprs of the iterators whose repr shows their state, as count's and repeat's do. */
const STATE_REPRS = new WeakMap<PyIterator, () => string>();

/** The class of an itertools iterator, which is also what the module calls to make one. */
function iteratorType(name: string): PyClass {
  let cls = classes.get(name);
  if (!cls) {
    cls = builtinClass(name);
    cls.module = 'itertools';
    cls.typeName = `itertools.${name}`;
    cls.dict.set('__module__', 'itertools');
    defineIteratorClass(cls);
    if (name === 'count' || name === 'repeat') {
      method(cls, '__repr__', 'none', 0, 0, (self) => (STATE_REPRS.get(self as PyIterator) as () => string)());
    }
    classes.set(name, cls);
  }
  return cls;
}

/** Makes the module's function for an iterator its class, as each itertools iterator is a type in CPython. */
function asType(fn: PyBuiltinFunction): PyClass {
  const cls = iteratorType(fn.name);
  cls.construct = (_cls, args, kwargs) => fn.run(args, kwargs);
  return cls;
}

// itertools.tee -------------------------------------------------------------------------------------------------------

interface TeeBuffer {
  /** What holds the items the buffer has yet to read. */
  source: PyValue;
  next: NextFunction;
  items: PyValue[];
  done: boolean;
}

function newTee(buffer: TeeBuffer, position: number): PyIterator {
  let index = position;
  const iterator = new PyIterator(
    iteratorType('_tee'),
    () => {
      if (index === buffer.items.length) {
        if (buffer.done) return DONE;
        const item = buffer.next();
        if (item === DONE) {
          buffer.done = true;
          return DONE;
        }
        currentRuntime().allocate(1);
        buffer.items.push(item);
      }
      return buffer.items[index++];
    },
    () => [buffer.source, buffer.items]
  );
  teeStates.set(iterator, () => newTee(buffer, index));
  return iterator;
}

const teeStates = new WeakMap<PyIterator, () => PyIterator>();

function newTeeOf(iterable: PyValue): PyIterator {
  const { next, held } = iterateHeld(iterable);
  return newTee({ source: held, next, items: [], done: false }, 0);
}

function tee(args: PyValue[]): PyValue {
  const [iterable, countValue] = args;
  const count = countValue === undefined ? 2n : toIndex(countValue);
  if (count < 0n) throw valueError('n must be >= 0');
  if (count === 0n) return newTuple([]);
  currentRuntime().ensureRoom(Number(count));
  const copyOf = iterable instanceof PyIterator ? teeStates.get(iterable) : undefined;
  const first = copyOf ? copyOf() : newTeeOf(iterable);
  const copies: PyValue[] = [first];
  while (copies.length < Number(count)) copies.push((teeStates.get(first) as () => PyIterator)());
  return newTuple(copies);
}

/** An iterator that makes each tuple only when it is asked for, as the combinatoric iterators of CPython do. */
function lazily(name: string, tuples: Generator<PyValue[]>, pools: PyValue[][]): PyIterator {
  return iteratorOf(
    name,
    () => {
      const result = tuples.next();
      if (result.done) return DONE;
      return newTuple(result.value);
    },
    () => pools
  );
}

function count(args: PyValue[], kwargs: Kwargs): PyValue {
  checkArgs(
    { qualified: 'count', min: 0, max: 2, style: 'takes', keywords: ['start', 'step'], named: 2 },
    args,
    kwargs
  );
  const start = argument(args, kwargs, 0, 'start') ?? 0n;
  const given = argument(args, kwargs, 1, 'step') ?? 1n;
  // A step of the int 1 counts in ints, as count's fast mode does, so a bool start or step counts as its int.
  const isUnitStep = given === 1n || given === true;
  const step = isUnitStep ? 1n : given;
  let current = isUnitStep && typeof start === 'boolean' ? BigInt(start) : start;
  return describedIterator(
    'count',
    () => {
      const value = current;
      current = binaryOp('+', current, step);
      return value;
    },
    () => [current],
    // As count_repr does, the step shows unless it is the int 1.
    () => (isUnitStep ? `count(${pyRepr(current)})` : `count(${pyRepr(current)}, ${pyRepr(step)})`)
  );
}

function cycle([iterable]: PyValue[]): PyValue {
  const { next, held } = iterateHeld(iterable);
  const saved: PyValue[] = [];
  let exhausted = false;
  let index = 0;
  return iteratorOf(
    'cycle',
    () => {
      if (!exhausted) {
        const item = next();
        if (item !== DONE) {
          currentRuntime().allocate(1);
          saved.push(item);
          return item;
        }
        exhausted = true;
      }
      if (saved.length === 0) return DONE;
      const item = saved[index];
      index = (index + 1) % saved.length;
      return item;
    },
    () => [held, saved]
  );
}

function repeat(args: PyValue[], kwargs: Kwargs): PyValue {
  checkArgs(
    { qualified: 'repeat', min: 1, max: 2, style: 'takes', keywords: ['object', 'times'], named: 2 },
    args,
    kwargs
  );
  const object = argument(args, kwargs, 0, 'object') as PyValue;
  const times = argument(args, kwargs, 1, 'times');
  let remaining = times === undefined ? -1n : toIndex(times);
  return describedIterator(
    'repeat',
    () => {
      if (remaining === 0n || (times !== undefined && remaining < 0n)) return DONE;
      if (times !== undefined) remaining--;
      return object;
    },
    () => [object],
    // As repeat_repr does, the count left shows when one was given, and a negative one as 0.
    () =>
      times === undefined
        ? `repeat(${pyRepr(object)})`
        : `repeat(${pyRepr(object)}, ${remaining < 0n ? 0n : remaining})`
  );
}

function accumulate(args: PyValue[], kwargs: Kwargs): PyValue {
  checkArgs(
    { qualified: 'accumulate', min: 1, max: 2, style: 'takes', keywords: ['iterable', 'func', 'initial'], named: 2 },
    args,
    kwargs
  );
  const { next, held } = iterateHeld(argument(args, kwargs, 0, 'iterable') as PyValue);
  const fn = argument(args, kwargs, 1, 'func') ?? None;
  const initial = kwargs?.get('initial') ?? None;
  let total: PyValue | undefined = initial === None ? undefined : initial;
  let started = initial === None;
  return iteratorOf(
    'accumulate',
    () => {
      if (!started) {
        started = true;
        return total as PyValue;
      }
      const item = next();
      if (item === DONE) return DONE;
      total = total === undefined ? item : fn === None ? binaryOp('+', total, item) : callValue(fn, [total, item]);
      return total;
    },
    () => [held, fn, total]
  );
}

function chain(iterables: PyValue[]): PyIterator {
  let index = 0;
  return chainOf(
    () => (index < iterables.length ? iterables[index++] : DONE),
    () => iterables
  );
}

function chainFromIterable([iterable]: PyValue[]): PyIterator {
  const { next, held } = iterateHeld(iterable);
  return chainOf(next, () => [held]);
}

/** Chains the items of the iterables that `nextIterable` returns one by one. */
function chainOf(nextIterable: NextFunction, holds: () => unknown[]): PyIterator {
  let inner: { next: NextFunction; held: PyValue } | undefined;
  return iteratorOf(
    'chain',
    () => {
      for (;;) {
        if (!inner) {
          const iterable = nextIterable();
          if (iterable === DONE) return DONE;
          inner = iterateHeld(iterable);
        }
        const item = inner.next();
        if (item !== DONE) return item;
        currentRuntime().spend();
        inner = undefined;
      }
    },
    () => [...holds(), inner?.held]
  );
}

// code-gauge-allow functionCognitiveComplexity -- Transcribes the index loop of itertools.combinations.
function* combinations(pool: PyValue[], r: number, withReplacement: boolean): Generator<PyValue[]> {
  const n = pool.length;
  if (!withReplacement && r > n) return;
  if (withReplacement && n === 0 && r > 0) return;
  currentRuntime().allocate(r);
  const indices = withReplacement ? Array.from({ length: r }, () => 0) : Array.from({ length: r }, (_, index) => index);
  const runtime = currentRuntime();
  yield indices.map((index) => pool[index]);
  for (;;) {
    runtime.spend();
    let i = r - 1;
    while (i >= 0 && indices[i] === (withReplacement ? n - 1 : i + n - r)) i--;
    if (i < 0) return;
    if (withReplacement) {
      const value = indices[i] + 1;
      for (let j = i; j < r; j++) indices[j] = value;
    } else {
      indices[i]++;
      for (let j = i + 1; j < r; j++) indices[j] = indices[j - 1] + 1;
    }
    yield indices.map((index) => pool[index]);
  }
}

function* permutations(pool: PyValue[], r: number): Generator<PyValue[]> {
  const n = pool.length;
  if (r > n) return;
  currentRuntime().allocate(n + r);
  const indices = Array.from({ length: n }, (_, index) => index);
  const cycles = Array.from({ length: r }, (_, index) => n - index);
  yield indices.slice(0, r).map((index) => pool[index]);
  const runtime = currentRuntime();
  while (n > 0) {
    let found = false;
    for (let i = r - 1; i >= 0; i--) {
      runtime.spend();
      cycles[i]--;
      if (cycles[i] === 0) {
        indices.push(...indices.splice(i, 1));
        cycles[i] = n - i;
      } else {
        const j = cycles[i];
        const index = indices[i];
        indices[i] = indices[n - j];
        indices[n - j] = index;
        yield indices.slice(0, r).map((index) => pool[index]);
        found = true;
        break;
      }
    }
    if (!found) return;
  }
}

function product(args: PyValue[], kwargs: Kwargs): PyValue {
  checkArgs(
    { qualified: 'product', min: 0, max: Number.POSITIVE_INFINITY, style: 'takes', keywords: ['repeat'] },
    args,
    kwargs
  );
  const times = Number(toIndex(kwargs?.get('repeat') ?? 1n));
  if (times < 0) throw valueError('repeat argument cannot be negative');
  const sources = args.map((iterable) => retainedItems(iterable));
  const pools: PyValue[][] = [];
  if (sources.length > 0) {
    currentRuntime().allocate(sources.length * times);
    for (let index = 0; index < times; index++) pushAll(pools, sources);
  }
  return lazily('product', productOf(pools), pools);
}

/** The tuples of the product in order, the last pool advancing fastest. */
function* productOf(pools: PyValue[][]): Generator<PyValue[]> {
  if (pools.some((pool) => pool.length === 0)) return;
  const indices = pools.map(() => 0);
  const runtime = currentRuntime();
  for (;;) {
    yield indices.map((index, position) => pools[position][index]);
    runtime.spend();
    let position = pools.length - 1;
    while (position >= 0 && indices[position] === pools[position].length - 1) indices[position--] = 0;
    if (position < 0) return;
    indices[position]++;
  }
}

// code-gauge-allow functionNcss -- Follows itertools.groupby, whose groups share one underlying iterator.
// code-gauge-allow functionCognitiveComplexity -- Follows itertools.groupby, whose groups share one underlying iterator.
function groupby(args: PyValue[], kwargs: Kwargs): PyValue {
  checkArgs(
    { qualified: 'groupby', min: 1, max: 2, style: 'takes', keywords: ['iterable', 'key'], named: 2 },
    args,
    kwargs
  );
  const { next, held } = iterateHeld(argument(args, kwargs, 0, 'iterable') as PyValue);
  const keyFn = argument(args, kwargs, 1, 'key') ?? None;
  let pending: PyValue | typeof DONE | undefined;
  let pendingKey: PyValue | undefined;
  const advance = (): void => {
    currentRuntime().spend();
    pending = next();
    if (pending !== DONE) pendingKey = keyFn === None ? pending : callValue(keyFn, [pending]);
  };
  let currentKey: PyValue | undefined;
  // The group that may still read items, compared by identity as CPython's groupby compares its current grouper.
  let currentGroup: object | undefined;
  return iteratorOf(
    'groupby',
    () => {
      if (pending === undefined) advance();
      while (pending !== DONE && currentKey !== undefined && equals(pendingKey as PyValue, currentKey)) advance();
      if (pending === DONE) return DONE;
      currentKey = pendingKey as PyValue;
      const groupKey = currentKey;
      const token = {};
      currentGroup = token;
      const group = iteratorOf(
        '_grouper',
        () => {
          if (pending === undefined) advance();
          if (pending === DONE || currentGroup !== token || !equals(pendingKey as PyValue, groupKey)) return DONE;
          const item = pending as PyValue;
          // Only this call holds the item while the next one is read.
          currentRuntime().handToNative(item);
          advance();
          return item;
        },
        () => [held, pending, pendingKey, groupKey]
      );
      return newTuple([groupKey, group]);
    },
    () => [held, keyFn, pending, pendingKey, currentKey]
  );
}

function sizeOf(value: PyValue | undefined, fallback: number): number {
  if (value === undefined || value === None) return fallback;
  const result = Number(toIndex(value));
  if (result < 0) throw valueError('r must be non-negative');
  return result;
}

function islice(args: PyValue[], kwargs: Kwargs): PyValue {
  checkArgs({ qualified: 'islice', min: 2, max: 4, style: 'expected' }, args, kwargs);
  const { start, stop, step } = isliceBounds(args.length === 2 ? [undefined, args[1]] : args.slice(1));
  const { next, held } = iterateHeld(args[0]);
  let position = 0;
  let nextIndex = start;
  // Transcribes islice_next: the items before the next index are consumed even when the stop ends the slice there.
  return iteratorOf(
    'islice',
    () => {
      for (; position < nextIndex; position++) {
        currentRuntime().spend();
        if (next() === DONE) return DONE;
      }
      if (stop !== undefined && position >= stop) return DONE;
      const item = next();
      if (item === DONE) return DONE;
      position++;
      nextIndex = stop === undefined ? nextIndex + step : Math.min(nextIndex + step, stop);
      return item;
    },
    () => [held]
  );
}

const MAX_SSIZE = (1n << 63n) - 1n;

/** Transcribes islice_new's checks, in which a bound that is no index or exceeds sys.maxsize counts as -1. */
function isliceBounds([startArg, stopArg, stepArg]: (PyValue | undefined)[]): {
  start: number;
  stop: number | undefined;
  step: number;
} {
  const start = isNone(startArg) ? 0 : ssizeOrMinusOne(startArg);
  const stop = isNone(stopArg) ? undefined : ssizeOrMinusOne(stopArg);
  if (stop === -1) throw valueError('Stop argument for islice() must be None or an integer: 0 <= x <= sys.maxsize.');
  if (start < 0 || (stop !== undefined && stop < 0)) {
    throw valueError('Indices for islice() must be None or an integer: 0 <= x <= sys.maxsize.');
  }
  const step = isNone(stepArg) ? 1 : ssizeOrMinusOne(stepArg);
  if (step < 1) throw valueError('Step for islice() must be a positive integer or None.');
  return { start, stop, step };
}

function isNone(value: PyValue | undefined): value is undefined {
  return value === undefined || value === None;
}

/** PyNumber_AsSsize_t with its error cleared, as islice_new does: -1 for a value that is no index or out of range. */
function ssizeOrMinusOne(value: PyValue): number {
  let index: bigint;
  try {
    index = toIndex(value);
  } catch (error) {
    if (error instanceof PyError) return -1;
    throw error;
  }
  return index > MAX_SSIZE || index < -MAX_SSIZE - 1n ? -1 : Number(index);
}

// code-gauge-allow functionCognitiveComplexity -- Follows itertools.zip_longest, which stops when every iterable is exhausted.
function zipLongest(args: PyValue[], kwargs: Kwargs): PyValue {
  if (kwargs && (kwargs.size > 1 || (kwargs.size === 1 && !kwargs.has('fillvalue')))) {
    throw typeError('zip_longest() got an unexpected keyword argument');
  }
  const fill = kwargs?.get('fillvalue') ?? None;
  const iterations = args.map((iterable) => iterateHeld(iterable));
  const nexts = iterations.map((iteration) => iteration.next);
  const finished = nexts.map(() => false);
  return iteratorOf(
    'zip_longest',
    () => {
      if (nexts.length === 0) return DONE;
      const items: PyValue[] = [];
      for (const [index, next] of nexts.entries()) {
        const item = finished[index] ? DONE : next();
        if (item === DONE) {
          finished[index] = true;
          items.push(fill);
        } else items.push(item);
      }
      return finished.every(Boolean) ? DONE : newTuple(items);
    },
    () => [fill, ...iterations.map((iteration) => iteration.held)]
  );
}

function filtering(
  name: string,
  keep: (fn: PyValue, item: PyValue, state: { dropping: boolean }) => boolean | 'stop'
): PyBuiltinFunction {
  return builtin(name, 'expected', 2, 2, ([fn, iterable]) => {
    const { next, held } = iterateHeld(iterable);
    const state = { dropping: true };
    let stopped = false;
    return iteratorOf(
      name,
      () => {
        if (stopped) return DONE;
        for (let item = next(); item !== DONE; item = next()) {
          currentRuntime().spend();
          const verdict = keep(fn, item, state);
          if (verdict === 'stop') {
            stopped = true;
            return DONE;
          }
          if (verdict) return item;
        }
        return DONE;
      },
      () => [fn, held]
    );
  });
}

function batched(args: PyValue[], kwargs: Kwargs): PyValue {
  checkArgs(
    { qualified: 'batched', min: 2, max: 2, style: 'takes', keywords: ['iterable', 'n', 'strict'], named: 2 },
    args,
    kwargs
  );
  const { next, held } = iterateHeld(argument(args, kwargs, 0, 'iterable') as PyValue);
  const size = Number(toIndex(argument(args, kwargs, 1, 'n') as PyValue));
  if (size < 1) throw valueError('n must be at least one');
  const strict = isTruthy(kwargs?.get('strict') ?? false);
  return iteratorOf(
    'batched',
    () => {
      const items: PyValue[] = [];
      while (items.length < size) {
        const item = next();
        if (item === DONE) break;
        currentRuntime().spend();
        items.push(item);
      }
      if (items.length === 0) return DONE;
      if (strict && items.length < size) throw valueError('batched(): incomplete batch');
      return newTuple(items);
    },
    () => [held]
  );
}

const teeClass = iteratorType('_tee');
teeClass.dict.set(
  '__copy__',
  builtin('__copy__', 'one', 1, 1, ([self]) => (teeStates.get(self as PyIterator) as () => PyIterator)())
);

registerModule('itertools', () => {
  const chainClass = iteratorType('chain');
  chainClass.construct = (_cls, args, kwargs) => {
    if (kwargs && kwargs.size > 0) throw typeError('chain() takes no keyword arguments');
    return chain(args);
  };
  method(chainClass, 'from_iterable', 'one', 1, 1, (_cls, [iterable]) => chainFromIterable([iterable]), {
    binding: 'class',
  });
  method(chainClass, '__class_getitem__', 'one', 1, 1, (owner, [key]) => newGenericAlias(owner, key), {
    binding: 'class',
  });
  return new Map<string, PyValue>([
    ['count', asType(builtin('count', 'takes', 0, 2, count, { keywords: ['start', 'step'], named: 2 }))],
    ['cycle', asType(builtin('cycle', 'expected', 1, 1, cycle))],
    ['repeat', asType(builtin('repeat', 'takes', 1, 2, repeat, { keywords: ['object', 'times'], named: 2 }))],
    [
      'accumulate',
      asType(builtin('accumulate', 'takes', 1, 2, accumulate, { keywords: ['iterable', 'func', 'initial'], named: 2 })),
    ],
    ['chain', chainClass],
    ['tee', builtin('tee', 'expected', 1, 2, tee, { module: 'itertools' })],
    ['combinations', asType(combinationsBuiltin('combinations', false))],
    ['combinations_with_replacement', asType(combinationsBuiltin('combinations_with_replacement', true))],
    [
      'permutations',
      asType(builtin('permutations', 'takes', 1, 2, permutationsOf, { keywords: ['iterable', 'r'], named: 2 })),
    ],
    ['product', asType(builtin('product', 'takes', 0, Number.POSITIVE_INFINITY, product, { keywords: ['repeat'] }))],
    ['groupby', asType(builtin('groupby', 'takes', 1, 2, groupby, { keywords: ['iterable', 'key'], named: 2 }))],
    ['islice', asType(builtin('islice', 'expected', 2, 4, islice))],
    ['zip_longest', asType(nativeFunction('zip_longest', zipLongest))],
    ['starmap', asType(builtin('starmap', 'expected', 2, 2, starmap))],
    ['takewhile', asType(filtering('takewhile', (fn, item) => (isTruthy(callValue(fn, [item])) ? true : 'stop')))],
    ['dropwhile', asType(filtering('dropwhile', keepAfterDropping))],
    [
      'filterfalse',
      asType(filtering('filterfalse', (fn, item) => !isTruthy(fn === None ? item : callValue(fn, [item])))),
    ],
    ['compress', asType(builtin('compress', 'takes', 2, 2, compress, { keywords: ['data', 'selectors'], named: 2 }))],
    ['pairwise', asType(builtin('pairwise', 'expected', 1, 1, pairwise))],
    [
      'batched',
      asType(builtin('batched', 'takes', 2, 2, batched, { keywords: ['iterable', 'n', 'strict'], named: 2 })),
    ],
  ]);
});

function combinationsBuiltin(name: string, withReplacement: boolean): PyBuiltinFunction {
  return builtin(
    name,
    'takes',
    2,
    2,
    (args, kwargs) => {
      const pool = retainedItems(argument(args, kwargs, 0, 'iterable') as PyValue);
      return lazily(name, combinations(pool, sizeOf(argument(args, kwargs, 1, 'r'), 0), withReplacement), [pool]);
    },
    { keywords: ['iterable', 'r'], named: 2 }
  );
}

function permutationsOf(args: PyValue[], kwargs: Kwargs): PyIterator {
  const pool = retainedItems(argument(args, kwargs, 0, 'iterable') as PyValue);
  return lazily('permutations', permutations(pool, sizeOf(argument(args, kwargs, 1, 'r'), pool.length)), [pool]);
}

/** The items of an iterable that an iterator keeps, charged as the storage they take. */
function retainedItems(iterable: PyValue): PyValue[] {
  const items = toArray(iterable);
  currentRuntime().allocate(items.length);
  return items;
}

function starmap([fn, iterable]: PyValue[]): PyIterator {
  const { next, held } = iterateHeld(iterable);
  return iteratorOf(
    'starmap',
    () => {
      const item = next();
      return item === DONE ? DONE : callValue(fn, toArray(item));
    },
    () => [fn, held]
  );
}

function keepAfterDropping(fn: PyValue, item: PyValue, state: { dropping: boolean }): boolean {
  if (state.dropping && isTruthy(callValue(fn, [item]))) return false;
  state.dropping = false;
  return true;
}

function compress(args: PyValue[], kwargs: Kwargs): PyIterator {
  const data = iterateHeld(argument(args, kwargs, 0, 'data') as PyValue);
  const selectors = iterateHeld(argument(args, kwargs, 1, 'selectors') as PyValue);
  return iteratorOf(
    'compress',
    () => {
      for (;;) {
        const item = data.next();
        const selector = selectors.next();
        if (item === DONE || selector === DONE) return DONE;
        if (isTruthy(selector)) return item;
        currentRuntime().spend();
      }
    },
    () => [data.held, selectors.held]
  );
}

function pairwise([iterable]: PyValue[]): PyIterator {
  const { next, held } = iterateHeld(iterable);
  let previous: PyValue | typeof DONE | undefined;
  return iteratorOf(
    'pairwise',
    () => {
      previous ??= next();
      if (previous === DONE) return DONE;
      const item = next();
      if (item === DONE) return DONE;
      const pair = newTuple([previous, item]);
      previous = item;
      return pair;
    },
    () => [held, previous]
  );
}

export { typeError };
