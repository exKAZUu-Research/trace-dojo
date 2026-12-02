import { pointee } from '../compilerPlaces';
import { copyRepresentation } from '../ops';
import { ElementPlace, PastEndPlace, RawPtr, sliceLength, UNIT_VALUE, type Value } from '../values';
import { isZeroSized } from './layout';
import { define, deref, type NativeContext, none, panic, some, unsupportedAtRun } from './support';

function pointer(value: unknown): RawPtr {
  return deref(value as never) as RawPtr;
}

function read([p]: Value[], ctx: NativeContext): Value {
  return copyRepresentation(pointee(pointer(p), ctx.span).get(), ctx.typeArgs[0]);
}

function moved(value: unknown, count: number, ctx: NativeContext): RawPtr {
  const ptr = pointer(value);
  if (count === 0) return ptr;
  if (isZeroSized(ctx.typeArgs[0], ctx)) unsupportedAtRun(ctx, 'サイズが 0 の型のポインタを 0 以外の個数ずらすこと');
  const { place } = ptr;
  // A single value is an array of one, so a pointer to it may move one past it and back.
  if (place instanceof PastEndPlace && count === -1) return new RawPtr(place.of);
  if (place && !(place instanceof ElementPlace) && !(place instanceof PastEndPlace) && count === 1) {
    return new RawPtr(new PastEndPlace(place));
  }
  if (!(place instanceof ElementPlace)) return panic(ctx, 'ポインタが値の外を指しました（未定義の動作です）。');
  const index = place.index + count;
  if (index < 0 || index > place.array.length) {
    return panic(ctx, 'ポインタが配列の外を指しました（未定義の動作です）。');
  }
  return new RawPtr(new ElementPlace(place.array, index, place.owner));
}

define({
  'ConstPtr<_>::add': ([p, n], ctx) => moved(p, Number(n as bigint), ctx),
  'MutPtr<_>::add': ([p, n], ctx) => moved(p, Number(n as bigint), ctx),
  'ConstPtr<_>::sub': ([p, n], ctx) => moved(p, -Number(n as bigint), ctx),
  'MutPtr<_>::sub': ([p, n], ctx) => moved(p, -Number(n as bigint), ctx),
  'ConstPtr<_>::offset': ([p, n], ctx) => moved(p, Number(n as bigint), ctx),
  'MutPtr<_>::offset': ([p, n], ctx) => moved(p, Number(n as bigint), ctx),
  'ConstPtr<[_]>::len': ([p], ctx) => BigInt(sliceLength(pointee(pointer(p), ctx.span).get())),
  'MutPtr<[_]>::len': ([p], ctx) => BigInt(sliceLength(pointee(pointer(p), ctx.span).get())),
  'ConstPtr<[_]>::is_empty': ([p], ctx) => sliceLength(pointee(pointer(p), ctx.span).get()) === 0,
  'MutPtr<[_]>::is_empty': ([p], ctx) => sliceLength(pointee(pointer(p), ctx.span).get()) === 0,
  'std::ptr::null': () => new RawPtr(undefined),
  'std::ptr::null_mut': () => new RawPtr(undefined),
  'ConstPtr<_>::is_null': ([p]) => !pointer(p).place,
  'MutPtr<_>::is_null': ([p]) => !pointer(p).place,
  'ConstPtr<_>::read': read,
  'MutPtr<_>::read': read,
  'MutPtr<_>::write': ([p, value], ctx) => {
    pointee(pointer(p), ctx.span).set(value);
    return UNIT_VALUE;
  },
  'ConstPtr<_>::as_ref': ([p], ctx) => (pointer(p).place ? some(ctx, pointee(pointer(p), ctx.span).get()) : none(ctx)),
  'MutPtr<_>::as_ref': ([p], ctx) => (pointer(p).place ? some(ctx, pointee(pointer(p), ctx.span).get()) : none(ctx)),
  'MutPtr<_>::as_mut': ([p], ctx) => (pointer(p).place ? some(ctx, pointee(pointer(p), ctx.span)) : none(ctx)),
});
