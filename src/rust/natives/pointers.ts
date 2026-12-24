import { exactCapacity } from '../capacity';
import { normalize } from '../infer';
import { derefOnce } from '../methods';
import { cloneValue, copyRepresentation } from '../ops';
import { isProgramPanic, RustPanic } from '../runtime';
import { shallow, type Type } from '../types';
import { BorrowGuard, CellBox, type Place, SharedBox, textOf, UNIT_VALUE, type Value, WeakRef } from '../values';
import { defaultValue } from './core';
import {
  callOwnedCallback,
  define,
  deref,
  err,
  type Native,
  type NativeContext,
  none,
  ok,
  panic,
  placeOf,
  some,
  takeNativeArg,
} from './support';

function shared(value: Value): SharedBox {
  return deref(value) as SharedBox;
}

function cell(value: Value): CellBox {
  return deref(value) as CellBox;
}

function elemType(ctx: NativeContext): Type {
  return ctx.typeArgs[0];
}

/** A new guard of a `RefCell`'s value, which goes at the end of the statement unless a variable keeps it. */
function borrowCell(ctx: NativeContext, target: CellBox, mutable: boolean): BorrowGuard {
  if (mutable ? target.borrows !== 0 : target.borrows < 0) {
    panic(ctx, mutable ? 'RefCell already borrowed' : 'RefCell already mutably borrowed');
  }
  target.borrows = mutable ? -1 : target.borrows + 1;
  const guard = new BorrowGuard(target, mutable);
  ctx.runtime.liveGuards.push(guard);
  return guard;
}

function dropValue(ctx: NativeContext, value: Value, type: Type): void {
  ctx.interp.dropper.drop(value, type);
}

/** `Rc`'s functions, which `Arc`'s share: both hold a `SharedBox`, as threads here run one at a time. */
const SHARED_POINTER_NATIVES: Record<string, Native> = {
  'Rc<str>::from': ([text], ctx) => {
    ctx.interp.dropper.activate();
    return new SharedBox(textOf(deref(text)));
  },
  // The slice a `Vec` holds, without its spare capacity, as `Rc<[T]>`'s.
  'Rc<[_]>::from': ([items], ctx) => {
    ctx.interp.dropper.activate();
    const source = deref(items) as Value[];
    // The shared slice is a new buffer, charged to the run's storage as the vector was.
    ctx.runtime.allocate(source.length);
    return new SharedBox(exactCapacity([...source]));
  },
  'Rc<_>::new': ([value], ctx) => {
    ctx.interp.dropper.activate();
    return new SharedBox(value);
  },
  'Rc<_>::strong_count': ([rc]) => BigInt(shared(rc).strong),
  'Rc<_>::weak_count': ([rc]) => BigInt(shared(rc).weak),
  'Rc<_>::downgrade': ([rc]) => {
    const box = shared(rc);
    box.weak++;
    return new WeakRef(box);
  },
  'Rc<_>::ptr_eq': ([a, b]) => shared(a).allocation === shared(b).allocation,
  'Rc<_>::as_ref': ([rc]) => shared(rc).value,
  'Rc<_>::try_unwrap': ([rc], ctx) => {
    const box = shared(rc);
    if (box.strong !== 1) return err(ctx, box);
    box.strong = 0;
    return ok(ctx, box.value);
  },
  'Rc<_>::into_inner': ([rc], ctx) => {
    const box = shared(rc);
    box.strong--;
    return box.strong === 0 ? some(ctx, box.value) : none(ctx);
  },
  'Rc<_>::unwrap_or_clone': ([rc], ctx) => {
    const box = shared(rc);
    if (box.strong === 1) {
      box.strong = 0;
      return box.value;
    }
    const type = elemType(ctx);
    const { dropper } = ctx.interp;
    let result: Value;
    try {
      result = cloneValue(type, box.value);
    } catch (error) {
      if (isProgramPanic(error)) {
        ctx.runtime.noteLeaving(error);
        dropper.dropStrong(box, type);
      }
      throw error;
    }
    try {
      ctx.runtime.withRoots([result], () => dropper.dropStrong(box, type));
    } catch (error) {
      if (isProgramPanic(error)) {
        ctx.runtime.noteLeaving(error);
        dropper.drop(result, type);
      }
      throw error;
    }
    return result;
  },
  'Rc<_>::get_mut': ([rc], ctx) => {
    const box = shared(rc);
    return box.strong === 1 && box.weak === 0 ? some(ctx, valuePlace(box)) : none(ctx);
  },
  'Rc<_>::make_mut': ([rc], ctx) => {
    const place = placeOf(rc);
    let box = shared(place);
    if (box.strong !== 1) {
      const type = elemType(ctx);
      const previous = box;
      box = new SharedBox(cloneValue(type, previous.value));
      place.set(box);
      ctx.interp.dropper.dropStrong(previous, type);
    } else if (box.weak > 0) {
      // The only `Rc` with `Weak`s left moves the value to an allocation of its own, which the `Weak`s lose.
      box.strong = 0;
      box = new SharedBox(box.value);
      place.set(box);
    }
    return valuePlace(box);
  },
};

define(Object.fromEntries(
  Object.entries(SHARED_POINTER_NATIVES).flatMap(([key, native]) => [
    [key, native],
    [key.replace(/^Rc</, 'Arc<'), native],
  ])
));

define({
  'Weak<_>::new': () => new WeakRef(undefined),
  'Weak<_>::upgrade': ([weak], ctx) => {
    const { box } = deref(weak) as WeakRef;
    if (!box || box.strong === 0) return none(ctx);
    box.strong++;
    return some(ctx, box);
  },
  'Weak<_>::strong_count': ([weak]) => BigInt((deref(weak) as WeakRef).box?.strong ?? 0),
  'Weak<_>::weak_count': ([weak]) => {
    const { box } = deref(weak) as WeakRef;
    return BigInt(box && box.strong > 0 ? box.weak : 0);
  },
  'Weak<_>::ptr_eq': ([a, b]) => (deref(a) as WeakRef).box?.allocation === (deref(b) as WeakRef).box?.allocation,
  'RefCell<_>::new': ([value], ctx) => {
    ctx.interp.dropper.activate();
    return new CellBox(value);
  },
  'RefCell<_>::borrow': ([self], ctx) => borrowCell(ctx, cell(self), false),
  'RefCell<_>::borrow_mut': ([self], ctx) => borrowCell(ctx, cell(self), true),
  'RefCell<_>::replace': ([self, value], ctx) => replaceRefCell(ctx, cell(self), value),
  'RefCell<_>::take': ([self], ctx) =>
    replaceRefCell(ctx, cell(self), defaultValue(ctx, elemType(ctx)), 'core/src/cell.rs:1434:14'),
  'RefCell<_>::into_inner': ([self]) => cell(self).value,
  'RefCell<_>::get_mut': ([self]) => cellPlace(cell(self)),
  'Ref<_>::clone': ([guard], ctx) => borrowCell(ctx, (deref(guard) as BorrowGuard).cell, false),
  'Cell<_>::new': ([value]) => new CellBox(value),
  'Cell<_>::get': ([self], ctx) => copyRepresentation(cell(self).value, ctx.typeArgs[0]),
  'Cell<_>::set': ([self, value], ctx) => {
    const target = cell(self);
    const old = target.value;
    target.value = value;
    dropValue(ctx, old, elemType(ctx));
    return UNIT_VALUE;
  },
  'Cell<_>::replace': ([self, value]) => replaceCell(cell(self), value),
  'Cell<_>::take': ([self], ctx) => replaceCell(cell(self), defaultValue(ctx, elemType(ctx))),
  'Cell<_>::into_inner': ([self]) => cell(self).value,
  'Cell<_>::get_mut': ([self]) => cellPlace(cell(self)),
  'Cell<_>::swap': ([self, other]) => {
    const a = cell(self);
    const b = cell(other);
    const value = a.value;
    a.value = b.value;
    b.value = value;
    return UNIT_VALUE;
  },
  'Cell<_>::update': (args, ctx) => {
    const target = cell(args[0]);
    const [type, callbackType] = ctx.typeArgs;
    const old = copyRepresentation(target.value, type);
    target.value = callOwnedCallback(ctx, takeNativeArg(args, 1), callbackType, [old], type);
    return UNIT_VALUE;
  },
  // `*` and autoderef of `Rc` and of `RefCell`'s guards, which reach what they point to.
  'Deref::deref': ([self], ctx) => {
    const type = normalize(shallow(ctx.typeArgs[0]));
    if (type.kind === 'ref') return type.mutable ? placeOf(self).get() : self;
    if (type.kind === 'adt' && type.def.builtin === 'Pin') return pinnedDeref(ctx, self, type.args[0], false);
    if (isTransparent(ctx.typeArgs[0])) return self;
    const target = deref(self);
    if (target instanceof SharedBox) return target.value;
    if (target instanceof BorrowGuard) return target.cell.value;
    return panic(ctx, `${describe(ctx.typeArgs[0])} は * でたどれません。`);
  },
  'DerefMut::deref_mut': ([self], ctx) => {
    const type = normalize(shallow(ctx.typeArgs[0]));
    if (type.kind === 'ref') return placeOf(self).get();
    if (type.kind === 'adt' && type.def.builtin === 'Pin') return pinnedDeref(ctx, self, type.args[0], true);
    if (isTransparent(ctx.typeArgs[0])) return self;
    const target = deref(self);
    if (target instanceof BorrowGuard && target.mutable) return target.place();
    return panic(ctx, `${describe(ctx.typeArgs[0])} は * で書き換えられません。`);
  },
});

function replaceRefCell(ctx: NativeContext, target: CellBox, value: Value, location?: string): Value {
  if (target.borrows === 0) return replaceCell(target, value);
  const error = new RustPanic('RefCell already borrowed', ctx.frame.trackedCaller ?? ctx.span, location);
  ctx.runtime.noteLeaving(error);
  ctx.runtime.withRoots([value], () => dropValue(ctx, value, elemType(ctx)));
  throw error;
}

function replaceCell(target: CellBox, value: Value): Value {
  const old = target.value;
  target.value = value;
  return old;
}

export function pinnedDeref(ctx: NativeContext, self: Value, pointer: Type, mutable: boolean): Value {
  const step = derefOnce(ctx.interp.program, pointer);
  if (step?.kind === 'user') {
    const trait = ctx.interp.program.traitDef(mutable ? 'DerefMut' : 'Deref');
    const method = trait.methods.get(mutable ? 'deref_mut' : 'deref')!;
    return ctx.interp.callFn(method, [pointer], [self], undefined, ctx.span, ctx.frame);
  }
  if (step?.kind === 'mutRef') return mutable ? placeOf(self).get() : deref(self);
  return self;
}

function valuePlace(box: SharedBox): Place {
  return {
    isPlace: true,
    get: () => box.value,
    set: (value) => {
      box.value = value;
    },
  };
}

function cellPlace(target: CellBox): Place {
  return {
    isPlace: true,
    get: () => target.value,
    set: (value) => {
      target.value = value;
    },
  };
}

function describe(type: Type): string {
  const t = normalize(shallow(type));
  return t.kind === 'adt' ? t.def.name : t.kind;
}

function isTransparent(type: Type | undefined): boolean {
  const t = type && normalize(shallow(type));
  return t?.kind === 'adt' && ['Box', 'Vec', 'String', 'PathBuf'].includes(t.def.builtin ?? '');
}
