import type { Span } from '../ast';
import type { Interpreter } from '../interpreter';
import { type Frame, isProgramPanic, MOVED, type Runtime, RustPanic, UnsupportedAtRun } from '../runtime';
import type { IntName, Type } from '../types';
import { EnumValue, isPlace, type Place, type Value } from '../values';

export interface NativeContext {
  interp: Interpreter;
  runtime: Runtime;
  frame: Frame;
  /** Where the program called the native, which its panics report, as `#[track_caller]` does. */
  span: Span;
  /** The concrete types of the native's type parameters: its impl's, then its own. */
  typeArgs: Type[];
  /** By-value arguments still owned by this native when it returns or unwinds. */
  discardedArgs?: readonly number[];
}

export type Native = (args: Value[], ctx: NativeContext) => Value;

export const NATIVES: Record<string, Native> = {};

export function onPanic<T>(ctx: NativeContext, run: () => T, cleanup: () => void): T {
  try {
    return run();
  } catch (error) {
    if (isProgramPanic(error)) {
      ctx.runtime.noteLeaving(error);
      cleanup();
    }
    throw error;
  }
}

export function define(natives: Record<string, Native>): void {
  Object.assign(NATIVES, natives);
}

export function panic(ctx: NativeContext, message: string): never {
  throw new RustPanic(message, ctx.frame.trackedCaller ?? ctx.span);
}

/** A panic inside a function of the standard library without `#[track_caller]`, which Rust reports where it is. */
export function libraryPanic(ctx: Pick<NativeContext, 'span'>, message: string, location: string): never {
  throw new RustPanic(message, ctx.span, location);
}

/** Where `core/src/num/mod.rs` expands the methods of an integer type, which their panics report. */
export function intImplLocation(name: IntName): string {
  return `core/src/num/mod.rs:${INT_IMPL_ROWS[name]}:5`;
}

const INT_IMPL_ROWS: Record<IntName, number> = {
  i8: 379,
  i16: 404,
  i32: 429,
  i64: 454,
  i128: 479,
  isize: 559,
  u8: 586,
  u16: 1234,
  u32: 1290,
  u64: 1322,
  u128: 1354,
  usize: 1452,
};

export function deref(value: Value): Value {
  let current = value;
  while (isPlace(current)) current = current.get();
  return current;
}

export function placeOf(value: Value): Place {
  if (!isPlace(value)) throw new Error('Expected a place');
  return value;
}

export function some(ctx: NativeContext, value: Value): Value {
  return new EnumValue(ctx.interp.program.adtDef('Option'), 1, [value]);
}

export function none(ctx: NativeContext): Value {
  return new EnumValue(ctx.interp.program.adtDef('Option'), 0, []);
}

export function option(ctx: NativeContext, value: Value | undefined, present: boolean): Value {
  return present ? some(ctx, value) : none(ctx);
}

export function ok(ctx: NativeContext, value: Value): Value {
  return new EnumValue(ctx.interp.program.adtDef('Result'), 0, [value]);
}

export function err(ctx: NativeContext, value: Value): Value {
  return new EnumValue(ctx.interp.program.adtDef('Result'), 1, [value]);
}

export function ordering(ctx: NativeContext, order: number): Value {
  return new EnumValue(ctx.interp.program.adtDef('Ordering'), Math.sign(order) + 1, []);
}

/** The results of running the program's code for each item, the earlier ones kept alive while it runs for the later. */
export function callForEach<T>(
  ctx: NativeContext,
  items: readonly T[],
  run: (item: T, index: number) => Value,
  cleanup: (initialized: Value[]) => void
): Value[] {
  const results: Value[] = [];
  return ctx.runtime.withRoots([results], () =>
    onPanic(
      ctx,
      () => {
        for (const [index, item] of items.entries()) results.push(run(item, index));
        return results;
      },
      () => cleanup(results)
    )
  );
}

export function takeNativeArg(args: Value[], index: number): Value {
  const value = args[index];
  args[index] = MOVED;
  return value;
}

/** Calls an owned callback after it has been moved out of the native arguments, dropping it before the result flows out. */
export function callOwnedCallback(
  ctx: NativeContext,
  callback: Value,
  callbackType: Type,
  inputs: Value[],
  resultType: Type
): Value {
  const { dropper } = ctx.interp;
  const dropCallback = (): void => dropper.drop(callback, callbackType);
  return ctx.runtime.withRoots([callback], () => {
    const result = onPanic(ctx, () => call(ctx, callback, inputs), dropCallback);
    return ctx.runtime.withRoots([result], () =>
      onPanic(
        ctx,
        () => {
          dropCallback();
          return result;
        },
        () => dropper.drop(result, resultType)
      )
    );
  });
}

export function call(ctx: NativeContext, fn: Value, args: Value[]): Value {
  return ctx.interp.callValue(fn, args, undefined);
}

export function isSome(value: Value): boolean {
  return (deref(value) as EnumValue).variant === 1;
}

export function int(value: Value): number {
  return Number(deref(value) as bigint);
}

export function unsupportedAtRun(ctx: NativeContext, what: string): never {
  throw new UnsupportedAtRun(`${what}は、この採点環境では使えません。`, ctx.span);
}
