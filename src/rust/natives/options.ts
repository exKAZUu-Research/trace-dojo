import type { Dropper } from '../drops';
import { DEFAULT_SPEC } from '../fmt';
import { described, fieldsPart, optionPart } from '../iterDebug';
import { cloneValue, copyRepresentation } from '../ops';
import { MOVED, writtenText } from '../runtime';
import { BOOL, type Type } from '../types';
import { ElementPlace, type EnumValue, type IterValue, textOf, type Value } from '../values';
import { defaultValue } from './core';
import { arrayIter, ownedIter } from './iterators';
import {
  call,
  callOwnedCallback,
  define,
  deref,
  err,
  type NativeContext,
  none,
  ok,
  panic,
  placeOf,
  some,
  takeNativeArg,
} from './support';

function opt(value: Value): EnumValue {
  return deref(value) as EnumValue;
}

function isSome(value: Value): boolean {
  return opt(value).variant === 1;
}

function isOk(value: Value): boolean {
  return opt(value).variant === 0;
}

function discarding(ctx: NativeContext, indices: readonly number[], result: Value): Value {
  ctx.discardedArgs = indices;
  return result;
}

function unwrapOr([self, fallback]: Value[], ctx: NativeContext): Value {
  return successful(self) ? discarding(ctx, [1], opt(self).fields[0]) : discarding(ctx, [0], fallback);
}

function successful(self: Value): boolean {
  return opt(self).def.builtin === 'Option' ? isSome(self) : isOk(self);
}

function testOutcome(args: Value[], ctx: NativeContext, variant: number, skipped: boolean): Value {
  const [self] = args;
  const value = opt(self);
  if (value.variant !== variant) return discarding(ctx, [1, 0], skipped);
  const payloadType = value.def.builtin === 'Result' ? variant : 0;
  return callOwnedCallback(ctx, takeNativeArg(args, 1), ctx.typeArgs.at(-1)!, [taken(ctx, self, payloadType)], BOOL);
}

function mapOr(args: Value[], ctx: NativeContext): Value {
  const [self, fallback] = args;
  if (!successful(self)) return discarding(ctx, [2, 0], fallback);
  const [output, callbackType] = ctx.typeArgs.slice(-2);
  ctx.discardedArgs = [1];
  return callOwnedCallback(ctx, takeNativeArg(args, 2), callbackType, [taken(ctx, self)], output);
}

function mapOrElse(args: Value[], ctx: NativeContext): Value {
  const [self] = args;
  const [output, fallbackType, mapType] = ctx.typeArgs.slice(-3);
  const success = successful(self);
  ctx.discardedArgs = [success ? 1 : 2];
  const payload = success ? [taken(ctx, self)] : opt(self).def.builtin === 'Result' ? [taken(ctx, self, 1)] : [];
  return callOwnedCallback(
    ctx,
    takeNativeArg(args, success ? 2 : 1),
    success ? mapType : fallbackType,
    payload,
    output
  );
}

function choose(ctx: NativeContext, self: Value, other: Value, keepSelf: boolean): Value {
  return keepSelf ? discarding(ctx, [1], self) : discarding(ctx, [0], other);
}

function inspectVariant(variant: number): (args: Value[], ctx: NativeContext) => Value {
  return ([self, f], ctx) => {
    const value = opt(self);
    if (value.variant === variant) {
      ctx.discardedArgs = [0];
      call(ctx, f, [value.fields[0]]);
      ctx.discardedArgs = undefined;
    }
    return self;
  };
}

function debugText(ctx: NativeContext, value: Value, type: Type): string {
  return writtenText(() => ctx.interp.formatter.debug(value, type, DEFAULT_SPEC, undefined));
}

const optionNatives: Record<string, (args: Value[], ctx: NativeContext) => Value> = {
  is_some: ([self]) => isSome(self),
  is_none: ([self]) => !isSome(self),
  is_some_and: (args, ctx) => testOutcome(args, ctx, 1, false),
  is_none_or: (args, ctx) => testOutcome(args, ctx, 1, true),
  unwrap: ([self], ctx) => {
    if (!isSome(self)) panic(ctx, 'called `Option::unwrap()` on a `None` value');
    return opt(self).fields[0];
  },
  expect: ([self, msg], ctx) => {
    if (!isSome(self)) panic(ctx, textOf(msg));
    return opt(self).fields[0];
  },
  unwrap_or: unwrapOr,
  unwrap_or_else: ([self, f], ctx) => (isSome(self) ? opt(self).fields[0] : call(ctx, f, [])),
  unwrap_or_default: ([self], ctx) => (isSome(self) ? opt(self).fields[0] : defaultValue(ctx, ctx.typeArgs[0])),
  map: ([self, f], ctx) => (isSome(self) ? some(ctx, call(ctx, f, [taken(ctx, self)])) : none(ctx)),
  map_or: mapOr,
  map_or_else: mapOrElse,
  inspect: inspectVariant(1),
  and_then: ([self, f], ctx) => (isSome(self) ? call(ctx, f, [taken(ctx, self)]) : none(ctx)),
  and: ([self, other], ctx) => (isSome(self) ? discarding(ctx, [0], other) : discarding(ctx, [1], none(ctx))),
  or: ([self, other], ctx) => choose(ctx, self, other, isSome(self)),
  or_else: ([self, f], ctx) => (isSome(self) ? self : call(ctx, f, [])),
  xor: ([self, other], ctx) => {
    if (isSome(self) && !isSome(other)) return self;
    if (!isSome(self) && isSome(other)) return other;
    return discarding(ctx, [0, 1], none(ctx));
  },
  filter: ([self, f], ctx) => {
    if (!isSome(self)) return self;
    ctx.discardedArgs = [0];
    if (!deref(call(ctx, f, [opt(self).fields[0]]))) return none(ctx);
    ctx.discardedArgs = undefined;
    return self;
  },
  ok_or: ([self, error], ctx) => (isSome(self) ? discarding(ctx, [1], ok(ctx, opt(self).fields[0])) : err(ctx, error)),
  ok_or_else: ([self, f], ctx) => (isSome(self) ? ok(ctx, opt(self).fields[0]) : err(ctx, call(ctx, f, []))),
  take: ([self], ctx) => {
    const place = placeOf(self);
    const value = place.get();
    place.set(none(ctx));
    return value;
  },
  take_if: (args, ctx) => {
    const current = opt(args[0]);
    if (current.variant !== 1) return discarding(ctx, [1], none(ctx));
    const predicate = takeNativeArg(args, 1);
    const field = new ElementPlace(current.fields, 0);
    const take = callOwnedCallback(ctx, predicate, ctx.typeArgs[1], [field], BOOL);
    return deref(take) ? optionNatives.take(args, ctx) : none(ctx);
  },
  replace: ([self, value], ctx) => {
    const place = placeOf(self);
    const old = place.get();
    place.set(some(ctx, value));
    return old;
  },
  insert: ([self, value], ctx) => {
    const place = placeOf(self);
    const old = opt(self);
    const created = some(ctx, value) as EnumValue;
    place.set(created);
    if (isSome(old)) ctx.runtime.withRoots([old], () => ctx.interp.dropper.drop(old.fields[0], ctx.typeArgs[0]));
    return new ElementPlace(created.fields, 0);
  },
  get_or_insert: ([self, value], ctx) => {
    const place = placeOf(self);
    if (!isSome(place.get())) place.set(some(ctx, value));
    else ctx.discardedArgs = [1];
    return new ElementPlace((place.get() as EnumValue).fields, 0);
  },
  get_or_insert_with: (args, ctx) => {
    const place = placeOf(args[0]);
    if (isSome(place.get())) ctx.discardedArgs = [1];
    else {
      const [type, callbackType] = ctx.typeArgs;
      const value = callOwnedCallback(ctx, takeNativeArg(args, 1), callbackType, [], type);
      place.set(some(ctx, value));
    }
    return new ElementPlace((place.get() as EnumValue).fields, 0);
  },
  as_ref: ([self], ctx) => (isSome(self) ? some(ctx, opt(self).fields[0]) : none(ctx)),
  as_mut: ([self], ctx) => (isSome(self) ? some(ctx, new ElementPlace(opt(self).fields, 0)) : none(ctx)),
  iter: ([self]) => outcomeIter(opt(self), 'ref'),
  iter_mut: ([self]) => outcomeIter(opt(self), 'mut'),
  into_iter: ([self], ctx) => ownedOutcomeIter(opt(self), ctx.typeArgs, ctx.interp.dropper),
  zip: ([self, other], ctx) =>
    isSome(self) && isSome(other)
      ? some(ctx, [opt(self).fields[0], opt(other).fields[0]])
      : discarding(ctx, [0, 1], none(ctx)),
};

/**
 * The payload of an `Option` or `Result` that a method consumes, moved out of it before a callback takes it, so that a
 * value the callback drops is no longer reachable through the consumed one. A `Copy` payload stays, since the caller's
 * copy may share it.
 */
function taken(ctx: NativeContext, self: Value, payloadType = 0): Value {
  const { fields } = opt(self);
  const payload = fields[0];
  if (!ctx.interp.checker.solver.isCopy(ctx.typeArgs[payloadType])) fields[0] = MOVED;
  return payload;
}

const resultNatives: Record<string, (args: Value[], ctx: NativeContext) => Value> = {
  is_ok: ([self]) => isOk(self),
  is_err: ([self]) => !isOk(self),
  is_ok_and: (args, ctx) => testOutcome(args, ctx, 0, false),
  is_err_and: (args, ctx) => testOutcome(args, ctx, 1, false),
  unwrap: ([self], ctx) => {
    if (!isOk(self)) {
      ctx.discardedArgs = [0];
      panic(
        ctx,
        `called \`Result::unwrap()\` on an \`Err\` value: ${debugText(ctx, opt(self).fields[0], ctx.typeArgs[1])}`
      );
    }
    return opt(self).fields[0];
  },
  expect: ([self, msg], ctx) => {
    if (!isOk(self)) {
      ctx.discardedArgs = [0];
      panic(ctx, `${textOf(msg)}: ${debugText(ctx, opt(self).fields[0], ctx.typeArgs[1])}`);
    }
    return opt(self).fields[0];
  },
  unwrap_err: ([self], ctx) => {
    if (isOk(self)) {
      ctx.discardedArgs = [0];
      panic(
        ctx,
        `called \`Result::unwrap_err()\` on an \`Ok\` value: ${debugText(ctx, opt(self).fields[0], ctx.typeArgs[0])}`
      );
    }
    return opt(self).fields[0];
  },
  expect_err: ([self, msg], ctx) => {
    if (isOk(self)) {
      ctx.discardedArgs = [0];
      panic(ctx, `${textOf(msg)}: ${debugText(ctx, opt(self).fields[0], ctx.typeArgs[0])}`);
    }
    return opt(self).fields[0];
  },
  unwrap_or: unwrapOr,
  unwrap_or_else: ([self, f], ctx) => (isOk(self) ? opt(self).fields[0] : call(ctx, f, [taken(ctx, self, 1)])),
  unwrap_or_default: ([self], ctx) => {
    if (isOk(self)) return opt(self).fields[0];
    ctx.discardedArgs = [0];
    return defaultValue(ctx, ctx.typeArgs[0]);
  },
  map: ([self, f], ctx) => (isOk(self) ? ok(ctx, call(ctx, f, [taken(ctx, self)])) : self),
  map_or: mapOr,
  map_or_else: mapOrElse,
  map_err: ([self, f], ctx) => (isOk(self) ? self : err(ctx, call(ctx, f, [taken(ctx, self, 1)]))),
  inspect: inspectVariant(0),
  inspect_err: inspectVariant(1),
  and_then: ([self, f], ctx) => (isOk(self) ? call(ctx, f, [taken(ctx, self)]) : self),
  and: ([self, other], ctx) => choose(ctx, self, other, !isOk(self)),
  or: ([self, other], ctx) => choose(ctx, self, other, isOk(self)),
  or_else: ([self, f], ctx) => (isOk(self) ? self : call(ctx, f, [taken(ctx, self, 1)])),
  ok: ([self], ctx) => (isOk(self) ? some(ctx, opt(self).fields[0]) : discarding(ctx, [0], none(ctx))),
  err: ([self], ctx) => (isOk(self) ? discarding(ctx, [0], none(ctx)) : some(ctx, opt(self).fields[0])),
  as_ref: ([self], ctx) => (isOk(self) ? ok(ctx, opt(self).fields[0]) : err(ctx, opt(self).fields[0])),
  as_mut: ([self], ctx) => {
    const place = new ElementPlace(opt(self).fields, 0);
    return isOk(self) ? ok(ctx, place) : err(ctx, place);
  },
  iter: ([self]) => outcomeIter(opt(self), 'ref'),
  iter_mut: ([self]) => outcomeIter(opt(self), 'mut'),
  into_iter: ([self], ctx) => ownedOutcomeIter(opt(self), ctx.typeArgs, ctx.interp.dropper),
};

const natives: Record<string, (args: Value[], ctx: NativeContext) => Value> = {};
for (const [name, native] of Object.entries(optionNatives)) natives[`Option<_>::${name}`] = native;
for (const target of ['String', 'Vec<_>', 'Box<_>']) {
  natives[`Option<${target}>::as_deref`] = optionNatives.as_ref;
  natives[`Option<${target}>::as_deref_mut`] = optionNatives.as_mut;
}
natives['Option<(_, _)>::unzip'] = ([self], ctx) => {
  const value = opt(self);
  if (value.variant === 0) return [none(ctx), none(ctx)];
  const [first, second] = value.fields[0] as Value[];
  return [some(ctx, first), some(ctx, second)];
};
for (const [name, native] of Object.entries(resultNatives)) natives[`Result<_, _>::${name}`] = native;
for (const [container, methods] of [
  ['Option<_>', optionNatives],
  ['Result<_, _>', resultNatives],
] as const) {
  natives[`&${container}::into_iter`] = methods.iter;
  natives[`&mut ${container}::into_iter`] = methods.iter_mut;
}
for (const prefix of ['Option<&_>', 'Option<&mut _>']) {
  natives[`${prefix}::copied`] = ([self], ctx) =>
    isSome(self) ? some(ctx, copyRepresentation(deref(opt(self).fields[0]), ctx.typeArgs[0])) : none(ctx);
  natives[`${prefix}::cloned`] = ([self], ctx) =>
    isSome(self) ? some(ctx, cloneValue(ctx.typeArgs[0], deref(opt(self).fields[0]))) : none(ctx);
}
natives['Result<&_, _>::copied'] = ([self], ctx) =>
  isOk(self) ? ok(ctx, copyRepresentation(deref(opt(self).fields[0]), ctx.typeArgs[0])) : self;
natives['Result<&_, _>::cloned'] = ([self], ctx) =>
  isOk(self) ? ok(ctx, cloneValue(ctx.typeArgs[0], deref(opt(self).fields[0]))) : self;
natives['Option<Option<_>>::flatten'] = ([self], ctx) => (isSome(self) ? opt(self).fields[0] : none(ctx));
natives['Option<Result<_, _>>::transpose'] = ([self], ctx) => {
  if (!isSome(self)) return ok(ctx, none(ctx));
  const inner = opt(opt(self).fields[0]);
  return inner.variant === 0 ? ok(ctx, some(ctx, inner.fields[0])) : err(ctx, inner.fields[0]);
};
natives['Result<Option<_>, _>::transpose'] = ([self], ctx) => {
  if (!isOk(self)) return some(ctx, err(ctx, opt(self).fields[0]));
  const inner = opt(opt(self).fields[0]);
  return inner.variant === 1 ? some(ctx, ok(ctx, inner.fields[0])) : none(ctx);
};
define(natives);

export function ownedOutcomeIter(value: EnumValue, types: Type[], dropper: Dropper): IterValue {
  if (value.def.builtin === 'Result' && value.variant === 1) {
    const error = value.fields[0];
    value.fields[0] = MOVED;
    dropper.drop(error, types[1]);
  }
  return outcomeIter(value, 'value', types[0]);
}

export function outcomeIter(value: EnumValue, mode: 'value' | 'ref' | 'mut', owned?: Type): IterValue {
  const isOption = value.def.builtin === 'Option';
  const present = value.variant === (isOption ? 1 : 0);
  const items = present ? [mode === 'mut' ? new ElementPlace(value.fields, 0) : value.fields[0]] : [];
  const iter = owned && mode === 'value' ? ownedIter(items, owned) : arrayIter(items);
  const name = { value: 'IntoIter', ref: 'Iter', mut: 'IterMut' }[mode];
  return described(iter, (show, item, target) => {
    const [value] = target.rest?.() ?? [];
    const inner = optionPart(value === undefined ? undefined : (indent, sink) => show(value, item, indent, sink));
    return fieldsPart(name, [['inner', isOption ? fieldsPart('Item', [['opt', inner]]) : inner]]);
  });
}
