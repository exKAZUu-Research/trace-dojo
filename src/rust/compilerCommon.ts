import type { Annotations } from './annotations';
import type { Expr } from './ast';
import type { Eval } from './compiler';
import { normalize } from './infer';
import { copyValue, needsCopy } from './ops';
import { ControlSignal, dropEach, type Frame, isProgramPanic, UNASSIGNED } from './runtime';
import { runtimeType } from './runtimeTypes';
import { type AdtDef, shallow, type Type } from './types';
import { EnumValue, isPlace, type Place, SliceView, StructValue, type Value } from './values';

export function copyForType(type: Type): ((value: Value, frame: Frame) => Value) | undefined {
  const t = normalize(shallow(type));
  if (t.kind === 'param' || (t.kind === 'adt' && t.def.projection)) {
    const concrete = runtimeType(t);
    return (value, frame) => {
      const resolved = concrete(frame);
      if (resolved.kind === 'array') return copyArray(value, frame);
      return needsCopy(resolved) ? copyValue(value) : value;
    };
  }
  if (t.kind === 'array') return copyArray;
  return needsCopy(t) ? copyValue : undefined;
}

function copyArray(value: Value, frame: Frame): Value {
  if (!(value instanceof SliceView)) return copyValue(value);
  frame.runtime.allocate(value.length);
  const copy = Array.from({ length: value.length }, (_, index) => copyValue(value.base[value.start + index]));
  frame.runtime.copyScalarStorage(value.base, copy);
  return copy;
}

export function evaluateValues(frame: Frame, reads: Eval[]): Value[] {
  return withEvaluatedValues(frame, reads, (values) => values);
}

export function withEvaluatedValues<T>(frame: Frame, reads: Eval[], use: (values: Value[]) => T): T {
  const values: Value[] = [];
  const borrows: Value[] = [];
  return frame.runtime.withRoots([values, borrows], () => {
    try {
      for (const [index, read] of reads.entries()) {
        const value = read(frame);
        values.push(value);
        if (frame.runtime.borrowCandidate(value, read.valueType, frame.typeArgs)) {
          borrows[index] = frame.runtime.borrowRoots([value]);
        }
      }
    } catch (error) {
      dropEvaluated(
        frame,
        error,
        { values, borrows },
        values.map((_, index) => ({ index, read: reads[index] }))
      );
      throw error;
    }
    return use(values);
  });
}

/**
 * Drops, last first, the operands of a tuple, an array, a struct or a call evaluated before a `?`, `return`, `break` or
 * panic left it: they belonged to what was being built.
 */
export function dropEvaluated(
  frame: Frame,
  error: unknown,
  roots: { values: Value[]; borrows?: Value[] },
  evaluated: { index: number; read: Eval }[]
): void {
  const { dropper } = frame.runtime;
  if (!dropper || !(error instanceof ControlSignal || isProgramPanic(error))) return;
  frame.runtime.noteLeaving(error);
  const outgoing = error instanceof ControlSignal ? error.value : undefined;
  frame.runtime.withOutgoingRoot(outgoing, () =>
    dropEach(
      evaluated.toReversed(),
      ({ index, read }) => {
        const value = roots.values[index];
        roots.values[index] = undefined;
        if (roots.borrows) roots.borrows[index] = undefined;
        if (read.valueType && !read.borrowed) dropper.drop(value, runtimeType(read.valueType)(frame));
      },
      frame
    )
  );
}

export class LocalPlace implements Place {
  readonly isPlace = true;
  constructor(
    readonly frame: Frame,
    readonly slot: number
  ) {}

  get(): Value {
    const value = this.frame.locals[this.slot];
    return value === UNASSIGNED ? undefined : value;
  }

  set(value: Value): void {
    this.frame.locals[this.slot] = value;
  }
}

export function construct(def: AdtDef, variant: number, args: Value[]): Value {
  return def.kind === 'enum' ? new EnumValue(def, variant, args) : new StructValue(def, args);
}

export function derefAll(value: Value): Value {
  let current = value;
  while (isPlace(current)) current = current.get();
  return current;
}

/** For comparisons of string-like types (`String == &str`), the type `str` that compares them alike. */
export function stringish(type: Type): Type | undefined {
  const t = stripRefs(type);
  if (t.kind === 'str' || (t.kind === 'adt' && t.def.builtin === 'String')) return { kind: 'str' };
  return undefined;
}

export function stripRefs(type: Type): Type {
  let t = normalize(shallow(type));
  while (t.kind === 'ref') t = normalize(shallow(t.target));
  return t;
}

export function isStringType(type: Type): boolean {
  const t = normalize(shallow(type));
  return t.kind === 'adt' && t.def.builtin === 'String';
}

export function isRefType(type: Type): boolean {
  return normalize(shallow(type)).kind === 'ref';
}

export function isPlaceExpr(expr: Expr, annotations: Annotations): boolean {
  if (expr.kind === 'path') {
    const res = annotations.paths.get(expr);
    return res?.kind === 'local' || res?.kind === 'capture' || (res?.kind === 'const' && !!res.def.ast.isStatic);
  }
  if (expr.kind === 'field') return true;
  if (expr.kind === 'index') return !annotations.indexes.get(expr)?.range;
  return expr.kind === 'unary' && expr.op === '*';
}
