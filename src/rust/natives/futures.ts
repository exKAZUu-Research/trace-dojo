import { derefOnce } from '../methods';
import { type BuiltinAdt, type FnDef } from '../types';
import { CellPlace, EnumValue, FutureValue, PENDING, StructValue, UNIT_VALUE, type Value } from '../values';
import { pinnedDeref } from './pointers';
import { call, define, deref, libraryPanic, type NativeContext, placeOf } from './support';

const identity = ([value]: Value[]): Value => value;

define({
  'AsyncFuture<_, _>::poll': pollFuture,
  'Ready<_>::poll': pollFuture,
  'Pending<_>::poll': pollFuture,
  // A `Box<F>` (or a `Pin<Box<F>>`) is the future it holds, which a pinned reference to it refers to.
  'Box<_>::poll': ([pinned, context], ctx) => pollInner(ctx, pinned, context),
  'Pin<Box<_>>::poll': ([pinned, context], ctx) => pollInner(ctx, pinned, context),
  '&mut Future::poll': ([pinned, context], ctx) => pollInner(ctx, placeOf(pinned).get(), context),
  'Pin<&mut _>::poll': ([pinned, context], ctx) => pollInner(ctx, placeOf(pinned).get(), context),
  'std::future::ready': ([value], ctx) => {
    let taken = false;
    const future = new FutureValue(
      () => {
        if (taken) libraryPanic(ctx, '`Ready` polled after completion', 'core/src/future/ready.rs:23:35');
        taken = true;
        future.release();
        return value;
      },
      [value],
      () => {
        if (!taken) ctx.interp.dropper.drop(value, ctx.typeArgs[0]);
      }
    );
    return future;
  },
  'std::future::pending': () => new FutureValue(() => PENDING),
  'Poll<_>::is_ready': ([value]) => (deref(value) as EnumValue).variant === 0,
  'Poll<_>::is_pending': ([value]) => (deref(value) as EnumValue).variant === 1,
  'Poll<_>::map': ([value, f], ctx) => {
    const result = deref(value) as EnumValue;
    return result.variant === 0 ? poll(ctx, call(ctx, f, [result.fields[0]])) : result;
  },
  'Context::from_waker': ([waker], ctx) => new StructValue(ctx.interp.program.adtDef('Context'), [waker]),
  'Context::waker': ([context]) => (deref(context) as StructValue).fields[0],
  'Waker::noop': (_args, ctx) => new CellPlace(unitStruct(ctx, 'Waker')),
  'Waker::wake': () => UNIT_VALUE,
  'Waker::wake_by_ref': () => UNIT_VALUE,
  'Waker::will_wake': () => true,
  'Waker::clone': (_args, ctx) => unitStruct(ctx, 'Waker'),
  'Future::into_future': identity,
  'Pin<_>::new': identity,
  'Pin<_>::new_unchecked': identity,
  'Pin<_>::into_inner': identity,
  'Pin<_>::as_mut': ([pinned], ctx) => pinnedDeref(ctx, pinned, ctx.typeArgs[0], true),
  'Pin<&mut _>::get_mut': identity,
  'Pin<_>::set': ([pinned, value], ctx) => {
    const pointer = ctx.typeArgs[0];
    ctx.discardedArgs = [1];
    const place = placeOf(pinnedDeref(ctx, pinned, pointer, true));
    const old = place.get();
    place.set(value);
    ctx.discardedArgs = undefined;
    ctx.interp.dropper.drop(old, derefOnce(ctx.interp.program, pointer)!.type);
    return UNIT_VALUE;
  },
  'Box<_>::pin': identity,
  'Box<_>::into_pin': identity,
  'std::pin::pin_value': identity,
});

/** Polls a future the library makes: an `async` block's, or `ready`'s or `pending`'s. */
function pollFuture([pinned, context]: Value[], ctx: NativeContext): Value {
  return poll(ctx, (deref(pinned) as FutureValue).poll(context));
}

/** Polls the future of type `F` (the impl's parameter) that `pinned` refers to. */
function pollInner(ctx: NativeContext, pinned: Value, context: Value): Value {
  const pollFn = ctx.interp.program.traitDef('Future').methods.get('poll') as FnDef;
  return ctx.interp.callFn(pollFn, [ctx.typeArgs[0]], [pinned, context], undefined, ctx.span, ctx.frame);
}

function poll(ctx: NativeContext, result: Value | typeof PENDING): Value {
  const def = ctx.interp.program.adtDef('Poll');
  return result === PENDING ? new EnumValue(def, 1, []) : new EnumValue(def, 0, [result]);
}

function unitStruct(ctx: NativeContext, type: BuiltinAdt): StructValue {
  return new StructValue(ctx.interp.program.adtDef(type), [UNIT_VALUE]);
}
