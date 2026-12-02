import type { MethodRes, ReceiverAdjust } from './annotations';
import type { Expr, Span } from './ast';
import type { Compiler, Eval } from './compiler';
import { construct, derefAll, evaluateValues, stripRefs } from './compilerCommon';
import { placeThrough, valueThrough } from './compilerPlaces';
import { borrowedOperand } from './compilerTemporaries';
import { normalize } from './infer';
import { innerUserIterator } from './iterTypes';
import { derefOnce } from './methods';
import { borrowedView } from './natives/iterators';
import { copyRepresentation, needsCopy } from './ops';
import { type Frame, MOVED } from './runtime';
import { runtimeType } from './runtimeTypes';
import { type FnDef, ref, shallow, type Type } from './types';
import { CellPlace, DynValue, FnValue, isPlace, IterValue, type Place, unboxed, type Value } from './values';

type ExprOf<K extends Expr['kind']> = Extract<Expr, { kind: K }>;

export function compileCall(c: Compiler, expr: ExprOf<'call'>): Eval {
  const { callee } = expr;
  const args = expr.args.map((arg) => c.value(arg));
  const span = expr.span;
  const callRow = expr.span.row;
  const res = callee.kind === 'path' ? c.annotations.paths.get(callee) : undefined;
  if (res?.kind === 'fn') return fnCall(c, res.fn, res.typeArgs, args, callRow, span);
  if (res?.kind === 'ctor') {
    const { def, variant } = res;
    return (frame) => {
      frame.runtime.allocate(args.length);
      return construct(def, variant, evaluateValues(frame, args));
    };
  }
  const once = c.annotations.callKinds.get(expr) === 'FnOnce';
  // A closure no variable holds (`(move |x| ..)(5)`) is a temporary, which goes when the statement ends.
  const calleeValue = once ? c.value(callee) : borrowedOperand(c, callee, c.read(callee));
  const operands = [calleeValue, ...args];
  const calleeType = once ? runtimeType(callee.ty!) : undefined;
  return (frame) => {
    const [value, ...values] = evaluateValues(frame, operands);
    // A closure reached through a reference (`F` of `&f`) stays its owner's.
    const owned = calleeType !== undefined && !isPlace(value) && shallow(calleeType(frame)).kind !== 'ref';
    const fn = derefAll(value);
    const closure = unboxed(fn);
    const invoke = (): Value => c.support.callValue(closure, values, callRow);
    if (!owned || !(closure instanceof FnValue) || !closure.dropCaptures) return invoke();
    return frame.runtime.withCleanup(invoke, () => {
      if (!frame.runtime.exiting) closure.dropCaptures?.();
    });
  };
}

export function compileMethodCall(c: Compiler, expr: ExprOf<'methodCall'>): Eval {
  const method = c.annotations.methods.get(expr);
  if (!method) throw new Error(`Unresolved method ${expr.method}`);
  const receiver = compileReceiver(c, expr, method);
  const { autoref, derefs } = method.receiver;
  // A `self` taken by value through owners (a `Box`) moves out what they own: the call owns it, not the owner.
  const movesOut = autoref === 'none' && method.fn.selfMode === 'value' && derefs.every((step) => step === 'own');
  receiver.valueType = movesOut ? derefedType(c, expr.receiver, derefs) : expr.receiver.ty;
  receiver.borrowed = !movesOut && (autoref !== 'none' || derefs.length > 0);
  const args = [receiver, ...expr.args.map((arg) => c.value(arg))];
  return fnCall(c, method.fn, method.typeArgs, args, expr.span.row, expr.methodSpan);
}

export function fnCall(c: Compiler, fn: FnDef, typeArgs: Type[], args: Eval[], callRow: number, span: Span): Eval {
  const runtimeArgs = typeArgs.map((arg) => runtimeType(arg));
  return (frame) => {
    const values = evaluateValues(frame, args);
    return c.support.callFn(
      fn,
      runtimeArgs.map((arg) => arg(frame)),
      values,
      callRow,
      span,
      frame
    );
  };
}

/** An iterator a `&mut` receiver makes of its place; the program's own stays there, so adapters advance it. */
function borrowedIterator(c: Compiler, place: (frame: Frame) => Place, iterFrom: (frame: Frame) => Type): Eval {
  return (frame) => new CellPlace(lentIterator(c, place(frame), iterFrom(frame)));
}

function lentIterator(c: Compiler, target: Place, type: Type): Value {
  // The program's iterator behind an `impl Iterator` or in `Box`es is lent as that iterator.
  const revealed = c.support.revealType(type);
  if (innerUserIterator(revealed)) return c.support.toIter(target, ref(revealed, true));
  const held = target.get();
  // A trait object lends the iterator it holds, whose state goes back into it.
  if (held instanceof DynValue) return c.support.toIter(target, ref(type, true));
  // An iterator of std stays its owner's: the adapter advances it without owning what it has left.
  if (held instanceof IterValue) return borrowedView(held);
  return c.support.toIter(held, type);
}

function compileReceiver(c: Compiler, expr: ExprOf<'methodCall'>, method: MethodRes): Eval {
  const adjust: ReceiverAdjust = method.receiver;
  const iterFrom = adjust.asIter ? runtimeType(stripRefs(expr.receiver.ty!)) : undefined;
  // The iterator a `&mut` lends is the one its derefs reach (the `Count` a `Box<Count>` owns).
  const lent = adjust.asIter ? runtimeType(stripRefs(derefedType(c, expr.receiver, adjust.derefs))) : undefined;
  if (adjust.autoref === 'mut') return mutReceiver(c, expr.receiver, adjust.derefs, lent);
  // An adapter that takes `self` through a `&mut` (`(&mut boxed).take(1)`) only borrows the iterator.
  if (lent && adjust.autoref === 'none' && adjust.derefs.includes('mutRef'))
    return lentReceiver(c, expr.receiver, adjust.derefs, lent);
  const read = receiverValue(c, expr.receiver, method);
  const derefsSelf = method.fn.selfMode === 'value' && adjust.autoref === 'none' && adjust.derefs.length > 0;
  if (iterFrom) return ownedIterator(c, expr.receiver, derefsSelf ? adjust.derefs : [], read, iterFrom);
  if (derefsSelf) {
    const self = derefedSelf(c, expr.receiver, adjust.derefs, read);
    return adjust.derefs.includes('mutRef') ? borrowedIteratorSelf(self) : self;
  }
  return read;
}

function receiverValue(c: Compiler, receiver: Expr, method: MethodRes): Eval {
  const adjust = method.receiver;
  const byValue = adjust.autoref === 'none' && method.fn.selfMode === 'value' && adjust.derefs.length === 0;
  // rustc reborrows a `&mut` receiver rather than moving it out of its variable.
  if (byValue && !isMutReference(receiver.ty)) return c.value(receiver);
  return valueThrough(c, receiver, adjust.derefs, adjust.autoref !== 'none');
}

function lentReceiver(
  c: Compiler,
  receiver: Expr,
  derefs: ReceiverAdjust['derefs'],
  lent: (frame: Frame) => Type
): Eval {
  const place = placeThrough(c, receiver, derefs);
  return (frame) => lentIterator(c, place(frame), lent(frame));
}

/** An iterator receiver taken by value; one moved out of its `Box` (`boxed.take(1)`) leaves the box, so only the adapter drops it. */
function ownedIterator(
  c: Compiler,
  receiver: Expr,
  derefs: ReceiverAdjust['derefs'],
  read: Eval,
  iterFrom: (frame: Frame) => Type
): Eval {
  const owned = derefs.length > 0 && derefs.every((step) => step === 'own');
  const source = owned ? derefedSelf(c, receiver, derefs, read) : read;
  return (frame) => c.support.toIter(source(frame), iterFrom(frame));
}

/** A receiver lent as `&mut self`, whose temporary owner, if any, drops when its statement ends. */
function mutReceiver(
  c: Compiler,
  receiver: Expr,
  derefs: ReceiverAdjust['derefs'],
  iterFrom: ((frame: Frame) => Type) | undefined
): Eval {
  const place = placeThrough(c, receiver, derefs);
  return iterFrom ? borrowedIterator(c, place, iterFrom) : place;
}

/** An iterator a `&mut` reaches (`(&mut it).take(2)`), which the adapter or consumer it is given to only borrows. */
function borrowedIteratorSelf(self: Eval): Eval {
  return (frame) => {
    const value = self(frame);
    return value instanceof IterValue ? borrowedView(value) : value;
  };
}

/**
 * A receiver taken by value after derefs: a `Copy` value is copied, and through owners only (a `Box`), one that is not
 * `Copy` moves out of the place that owns it.
 */
function derefedSelf(c: Compiler, receiver: Expr, derefs: ReceiverAdjust['derefs'], read: Eval): Eval {
  const adjusted = runtimeType(derefedType(c, receiver, derefs));
  const owner = derefs.every((step) => step === 'own') ? placeThrough(c, receiver, derefs) : undefined;
  return (frame) => {
    const self = adjusted(frame);
    if (c.isCopy(self)) return needsCopy(self) ? copyRepresentation(read(frame), self) : read(frame);
    if (!owner) return read(frame);
    const place = owner(frame);
    const value = place.get();
    place.set(MOVED);
    return value;
  };
}

function derefedType(c: Compiler, receiver: Expr, derefs: ReceiverAdjust['derefs']): Type {
  let type = receiver.ty!;
  for (let index = 0; index < derefs.length; index++) type = derefOnce(c.program, type)?.type ?? type;
  return type;
}

function isMutReference(type: Type | undefined): boolean {
  const t = type && normalize(shallow(type));
  return t?.kind === 'ref' && t.mutable;
}
