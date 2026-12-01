import type { MethodRes, ReceiverAdjust } from './annotations';
import type { Expr, Span } from './ast';
import type { Compiler, Eval } from './compiler';
import { construct, derefAll, evaluateValues, isPlaceExpr, stripRefs } from './compilerCommon';
import { placeThrough, valueThrough } from './compilerPlaces';
import { borrowedOperand, dropsBorrowedTemporary, holdTemporary } from './compilerTemporaries';
import { normalize } from './infer';
import { isUserIterator } from './iterTypes';
import { derefOnce } from './methods';
import { borrowedView } from './natives/iterators';
import { copyValue, needsCopy } from './ops';
import { type Frame, MOVED } from './runtime';
import { runtimeType } from './runtimeTypes';
import { type FnDef, shallow, type Type } from './types';
import { CellPlace, DynValue, FnValue, isPlace, IterValue, type Place, type Value } from './values';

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
    const closure = fn instanceof DynValue ? fn.value : fn;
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
  return (frame) => {
    const target = place(frame);
    const type = iterFrom(frame);
    return new CellPlace(c.support.toIter(isUserIterator(type) ? target : target.get(), type));
  };
}

function compileReceiver(c: Compiler, expr: ExprOf<'methodCall'>, method: MethodRes): Eval {
  const adjust: ReceiverAdjust = method.receiver;
  const iterFrom = adjust.asIter ? runtimeType(stripRefs(expr.receiver.ty!)) : undefined;
  if (adjust.autoref === 'mut') return mutReceiver(c, expr.receiver, adjust.derefs, iterFrom);
  const byValue = adjust.autoref === 'none' && method.fn.selfMode === 'value' && adjust.derefs.length === 0;
  // rustc reborrows a `&mut` receiver rather than moving it out of its variable.
  const reborrowed = byValue && isMutReference(expr.receiver.ty);
  const borrowed = adjust.autoref !== 'none';
  const read =
    byValue && !reborrowed ? c.value(expr.receiver) : valueThrough(c, expr.receiver, adjust.derefs, borrowed);
  if (iterFrom) return (frame) => c.support.toIter(read(frame), iterFrom(frame));
  if (method.fn.selfMode === 'value' && adjust.autoref === 'none' && adjust.derefs.length > 0) {
    const self = derefedSelf(c, expr.receiver, adjust.derefs, read);
    return adjust.derefs.includes('mutRef') ? borrowedIteratorSelf(self) : self;
  }
  return read;
}

/** A receiver lent as `&mut self`, whose temporary owner, if any, drops when its statement ends. */
function mutReceiver(
  c: Compiler,
  receiver: Expr,
  derefs: ReceiverAdjust['derefs'],
  iterFrom: ((frame: Frame) => Type) | undefined
): Eval {
  const place = placeThrough(c, receiver, derefs);
  if (iterFrom) return borrowedIterator(c, place, iterFrom);
  if (derefs.length === 0) return dropsBorrowedTemporary(c, receiver, place);
  return derefs.every((step) => step === 'own') ? dropsOwnedTemporary(c, receiver, derefs, place) : place;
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
    if (c.isCopy(self)) return needsCopy(self) ? copyValue(read(frame)) : read(frame);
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

/** A temporary owner (`Box::new(..)`) lent through to a `&mut self` method, whose value drops when its statement ends. */
function dropsOwnedTemporary(c: Compiler, receiver: Expr, derefs: ReceiverAdjust['derefs'], place: Eval): Eval {
  if (isPlaceExpr(receiver, c.annotations)) return place;
  const dropped = c.droppedType(derefedType(c, receiver, derefs));
  if (!dropped) return place;
  return (frame) => {
    const target = place(frame);
    holdTemporary(frame, target, dropped(frame));
    return target;
  };
}

function isMutReference(type: Type | undefined): boolean {
  const t = type && normalize(shallow(type));
  return t?.kind === 'ref' && t.mutable;
}
