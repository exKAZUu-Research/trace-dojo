import type { Condition, Expr, MatchArm, Pattern } from './ast';
import type { Compiler, Eval } from './compiler';
import { compileGuardedMatcher, compilePatternInput, takesWhole } from './compilerPatterns';
import { releaseIterator } from './drops';
import { normalize } from './infer';
import { ControlSignal, type Frame, isProgramPanic } from './runtime';
import { runtimeType } from './runtimeTypes';
import { resolve, shallow, type Type } from './types';
import { DONE, type IterValue, type Place, UNIT_VALUE, type Value } from './values';

type ExprOf<K extends Expr['kind']> = Extract<Expr, { kind: K }>;
const NO_MATCH: unique symbol = Symbol('no match');
type MatchResult = Value | typeof NO_MATCH;
type ConditionalEval = (frame: Frame, onMatch: () => MatchResult) => MatchResult;

export function compileIf(c: Compiler, expr: ExprOf<'if'>, asStatement: boolean): Eval {
  const cond = compileCondition(c, expr.cond);
  const condLocals = expr.cond.kind === 'let' ? c.patternSlots(expr.cond.pattern) : [];
  const then = c.compileBlock(expr.consequent, asStatement);
  const otherwise = expr.else && (asStatement ? c.statement(expr.else) : c.value(expr.else));
  return (frame) => {
    frame.runtime.spend();
    const result = cond(frame, () => frame.withinScope(condLocals, () => then(frame)));
    if (result !== NO_MATCH) return result;
    return otherwise ? otherwise(frame) : UNIT_VALUE;
  };
}

export function compileMatch(c: Compiler, expr: ExprOf<'match'>, asStatement: boolean): Eval {
  const scrutinee = compilePatternInput(
    c,
    expr.scrutinee,
    expr.arms.map((arm) => arm.pattern)
  );
  const arms = expr.arms.map((arm) => compileArm(c, expr, arm, asStatement));
  return (frame) => {
    frame.runtime.spend();
    const { value, place } = scrutinee(frame);
    return frame.runtime.withRoots([place], () => {
      for (const arm of arms) {
        const result = arm(frame, value, place);
        if (result !== NO_MATCH) return result;
      }
      throw new Error('No arm matched');
    });
  };
}

/** An arm, giving its body's value when its pattern matches and its guard holds, or `NO_MATCH` to try the next. */
function compileArm(
  c: Compiler,
  expr: ExprOf<'match'>,
  arm: MatchArm,
  asStatement: boolean
): (frame: Frame, value: Value, place: Place) => Value | typeof NO_MATCH {
  const matcher = compileGuardedMatcher(c, arm.pattern);
  const guard = arm.guard && compileGuard(c, arm.guard);
  const body = asStatement ? c.statement(arm.body) : c.value(arm.body);
  const slots = c.patternSlots(arm.pattern);
  const takeAll = takesWhole(c, expr.scrutinee, arm.pattern);
  return (frame, value, place) => {
    for (const moveOut of matcher(frame, value, () => place, !!guard)) {
      const run = (): Value => {
        moveOut();
        takeAll?.(frame);
        return frame.withinScope(slots, () => body(frame));
      };
      if (!guard) return run();
      try {
        const result = guard(frame, run);
        if (result !== NO_MATCH) return result;
      } finally {
        frame.endScope(slots, false);
      }
    }
    return NO_MATCH;
  };
}

function compileGuard(c: Compiler, conds: Condition[]): ConditionalEval {
  let holds: ConditionalEval = finishGuard;
  for (const cond of conds.toReversed()) {
    const rest = holds;
    const part = compileCondition(c, cond);
    const slots = cond.kind === 'let' ? c.patternSlots(cond.pattern) : [];
    holds = (frame, onMatch) => part(frame, () => frame.withinScope(slots, () => rest(frame, onMatch)));
  }
  return holds;
}

const finishGuard: ConditionalEval = (_frame, onMatch) => onMatch();

export function compileLoop(c: Compiler, expr: ExprOf<'loop'>): Eval {
  const body = c.compileBlock(expr.body, true);
  const label = expr.label;
  const isBlock = expr.isBlock === true;
  return (frame) => {
    for (;;) {
      frame.runtime.spend();
      const signal = runBody(body, frame, label, isBlock);
      if (signal) return signal.value ?? UNIT_VALUE;
    }
  };
}

export function compileWhile(c: Compiler, expr: ExprOf<'while'>): Eval {
  const cond = compileCondition(c, expr.cond);
  const letPattern = expr.cond.kind === 'let' ? expr.cond.pattern : undefined;
  const condLocals = letPattern ? c.patternSlots(letPattern) : [];
  const body = c.compileBlock(expr.body, true);
  const label = expr.label;
  const row = letPattern ? c.stepRow(expr.span) : undefined;
  const answered = bindsAnswer(letPattern);
  const iteration = (frame: Frame): MatchResult =>
    cond(frame, () =>
      frame.withinScope(condLocals, () => {
        stepBinding(frame, row, answered);
        return body(frame);
      })
    );
  return (frame) => {
    for (;;) {
      frame.runtime.spend();
      if (whileFinished(iteration, frame, label)) return UNIT_VALUE;
    }
  };
}

function whileFinished(iteration: (frame: Frame) => MatchResult, frame: Frame, label: string | undefined): boolean {
  try {
    return iteration(frame) === NO_MATCH;
  } catch (error) {
    if (!isLoopJump(error, label)) throw error;
    return error.kind === 'break';
  }
}

export function compileFor(c: Compiler, expr: ExprOf<'for'>): Eval {
  const loopInfo = c.annotations.loops.get(expr);
  if (!loopInfo) throw new Error('Unchecked for');
  const iterable = c.value(expr.iterable);
  const fromType = runtimeType(loopInfo.from);
  const iteration = compileForIteration(c, expr, loopInfo.item);
  // `for x in &mut it` only borrows `it`, whose owner drops what the loop leaves.
  const from = normalize(shallow(loopInfo.from));
  const borrowed = from.kind === 'ref' && from.mutable;
  return (frame) => {
    const source = iterable(frame);
    const iterator = c.support.toIter(source, fromType(frame), expr.iterable.span) as IterValue;
    const leave = (): void => {
      if (borrowed) releaseIterator(iterator);
      else frame.runtime.dropper?.dropRest(iterator);
    };
    return frame.runtime.withRoots([iterator], () =>
      frame.runtime.withActiveBorrows([iterator], () => runIterations(frame, iterator, iteration, leave))
    );
  };
}

function runIterations(
  frame: Frame,
  iterator: IterValue,
  iteration: (frame: Frame, value: Value) => boolean,
  leave: () => void
): Value {
  try {
    for (;;) {
      frame.runtime.spend();
      const next = iterator.next();
      if (next === DONE || iteration(frame, next)) break;
    }
  } catch (error) {
    if (error instanceof ControlSignal) frame.runtime.withOutgoingRoot(error.value, leave);
    else if (isProgramPanic(error)) leave();
    throw error;
  }
  leave();
  return UNIT_VALUE;
}

function compileForIteration(c: Compiler, expr: ExprOf<'for'>, item: Type): (frame: Frame, value: Value) => boolean {
  const itemType = runtimeType(item);
  const bind = c.compileOwnedBinder(expr.pattern);
  const patternSlots = c.patternSlots(expr.pattern);
  const body = c.compileBlock(expr.body, true);
  const label = expr.label;
  const row = c.stepRow(expr.span);
  const answered = bindsAnswer(expr.pattern);
  return (frame, value) => {
    const place = bind(frame, value);
    return frame.runtime.withRoots([place], () =>
      frame.runtime.withCleanup(
        () =>
          frame.withinScope(patternSlots, () => {
            stepBinding(frame, row, answered);
            return !!runBody(body, frame, label);
          }),
        () => {
          if (!frame.runtime.exiting) frame.runtime.dropper?.drop(place.get(), itemType(frame));
        }
      )
    );
  };
}

function compileCondition(c: Compiler, cond: Condition): ConditionalEval {
  if (cond.kind === 'expr') {
    const value = c.value(cond.expr);
    return (frame, onMatch) => {
      const mark = frame.runtime.liveGuards.length;
      const result = value(frame);
      // A condition's temporaries (a `RefCell`'s guard) go before its branch runs.
      frame.runtime.releaseGuards(frame, mark);
      return result ? onMatch() : NO_MATCH;
    };
  }
  const input = compilePatternInput(c, cond.value, [cond.pattern]);
  const matcher = c.compileMatcher(cond.pattern);
  const takeAll = takesWhole(c, cond.value, cond.pattern);
  return (frame, onMatch) => {
    const mark = frame.runtime.liveGuards.length;
    let kept: Value;
    // Edition 2024 drops the scrutinee's temporaries when the matched branch ends, or before `else` runs.
    try {
      const { value, place } = input(frame);
      const result = frame.runtime.withRoots([place], () => {
        if (!matcher(frame, value, () => place)) return NO_MATCH;
        takeAll?.(frame);
        return onMatch();
      });
      if (result !== NO_MATCH) kept = result;
      return result;
    } catch (error) {
      frame.runtime.noteLeaving(error);
      if (error instanceof ControlSignal) kept = error.value;
      throw error;
    } finally {
      frame.runtime.withOutgoingRoot(kept, () => frame.runtime.releaseGuards(frame, mark, kept));
    }
  };
}

function stepBinding(frame: Frame, row: number | undefined, answered: boolean): void {
  if (row !== undefined) frame.runtime.steps.stepBinding(row, answered);
}

/** Runs a loop's body once, returning the `break` that ends the loop, if any; a `continue` goes on. */
function runBody(body: Eval, frame: Frame, label: string | undefined, isBlock = false): ControlSignal | undefined {
  try {
    body(frame);
  } catch (error) {
    if (!isLoopJump(error, label, isBlock)) throw error;
    if (error.kind === 'break') return error;
  }
  return undefined;
}

function isLoopJump(error: unknown, label: string | undefined, isBlock = false): error is ControlSignal {
  return (
    error instanceof ControlSignal &&
    error.kind !== 'return' &&
    (error.label === undefined ? !isBlock : error.label === label)
  );
}

/** Whether a loop's pattern binds a value learners write down: a number, a `bool`, a `char`, or a string. */
function bindsAnswer(pattern: Pattern | undefined): boolean {
  if (!pattern) return false;
  if (pattern.kind === 'tuple' || pattern.kind === 'tupleStruct' || pattern.kind === 'struct') return true;
  const type = normalize(shallow(resolve(pattern.ty ?? { kind: 'tuple', elems: [] }, true)));
  return isAnswerType(type);
}

function isAnswerType(type: Type): boolean {
  const t = normalize(shallow(type));
  if (t.kind === 'int' || t.kind === 'float' || t.kind === 'bool' || t.kind === 'char' || t.kind === 'str') return true;
  if (t.kind === 'ref') return isAnswerType(t.target);
  return t.kind === 'adt' && t.def.builtin === 'String';
}
