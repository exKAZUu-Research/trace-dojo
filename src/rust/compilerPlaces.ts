import type { IndexRes } from './annotations';
import type { Expr, Span } from './ast';
import { madeString, stringCapacity } from './capacity';
import type { Compiler, Eval, PlaceEval } from './compiler';
import { derefAll, evaluateValues, LocalPlace } from './compilerCommon';
import { dropsBorrowedTemporary } from './compilerTemporaries';
import { normalize } from './infer';
import { derefOnce } from './methods';
import { type Frame, MOVED, RustPanic, UnsupportedAtRun } from './runtime';
import { runtimeType } from './runtimeTypes';
import { type DerefKind, resolve, shallow, substitute, type Type } from './types';
import { bytesOf, valueOfBytes } from './unionBytes';
import { decodeUtf8 } from './utf8';
import {
  AccessorPlace,
  CellPlace,
  ElementPlace,
  isPlace,
  type MapValue,
  PastEndPlace,
  type Place,
  type RangeValue,
  type RawPtr,
  sliceBase,
  sliceGet,
  sliceLength,
  SliceView,
  type StructValue,
  textOf,
  type Value,
} from './values';

type ExprOf<K extends Expr['kind']> = Extract<Expr, { kind: K }>;
type Derefs = DerefKind[];

/**
 * The place `expr` is. A place only read (`mutable` false, as a shared borrow made into a raw pointer is) goes through
 * the program's `Deref` and `Index` rather than `DerefMut` and `IndexMut`, which a type may not have.
 */
export function compilePlace(c: Compiler, expr: Expr, mutable = true): PlaceEval {
  const place = directPlace(c, expr, mutable);
  if (place) return place;
  const value = c.value(expr);
  return (frame) => new CellPlace(value(frame));
}

function directPlace(c: Compiler, expr: Expr, mutable: boolean): PlaceEval | undefined {
  switch (expr.kind) {
    case 'path': {
      return pathPlace(c, expr);
    }
    case 'field': {
      return fieldPlace(c, expr, mutable);
    }
    case 'index': {
      return indexPlace(c, expr, mutable);
    }
    case 'unary': {
      return expr.op === '*' ? derefPlace(c, expr, mutable) : undefined;
    }
    default: {
      return undefined;
    }
  }
}

function pathPlace(c: Compiler, expr: ExprOf<'path'>): PlaceEval | undefined {
  const res = c.annotations.paths.get(expr);
  if (res?.kind === 'local') {
    const slot = res.local.slot;
    if (res.local.mode === 'refMut') return (frame) => frame.locals[slot] as Place;
    return (frame) => new LocalPlace(frame, slot);
  }
  if (res?.kind === 'capture') {
    const index = res.index;
    const local = res.local;
    if (local.mode === 'refMut') return (frame) => frame.captures[index].get() as Place;
    return (frame) => frame.captures[index];
  }
  if (res?.kind === 'const' && res.def.ast.isMutable) {
    const def = res.def;
    return (frame) => c.support.staticPlace(def, frame);
  }
  return undefined;
}

function fieldPlace(c: Compiler, expr: ExprOf<'field'>, mutable: boolean): PlaceEval | undefined {
  const field = c.annotations.fields.get(expr);
  if (!field) return undefined;
  const through = placeThrough(c, expr.operand, field.derefs, mutable);
  // A temporary the field is taken from (`make().0`, or `boxed().0` through its `Box`, which is its value) goes when the
  // statement ends, with what is left of it.
  const owned = field.derefs.every((step) => step === 'own');
  const base = owned ? (dropsBorrowedTemporary(c, expr.operand, through) as PlaceEval) : through;
  const { index } = field;
  if (field.range) return rangeFieldPlace(base, rangeEndpoint(expr.name));
  const union = unionFields(expr);
  if (union) {
    return (frame) => {
      const fields = (base(frame).get() as StructValue).fields;
      return new AccessorPlace(
        () => {
          // A write into what this reads (`u.p.x = 3`) changes this value, so the union holds an aggregate as the
          // field's. A scalar is written back through the setter, which keeps the bytes of a wider field.
          const value = readUnionField(fields, union, index, expr.span);
          if (typeof value === 'object') {
            fields.fill(MOVED);
            fields[index] = value;
          }
          return value;
        },
        (value) => setUnionField(fields, union, index, value)
      );
    };
  }
  return (frame) => {
    const place = base(frame);
    const value = place.get();
    const fields = Array.isArray(value) ? value : (value as StructValue).fields;
    return new ElementPlace(fields, index, temporaryOwner(place));
  };
}

function rangeFieldPlace(base: PlaceEval, endpoint: 'start' | 'end'): PlaceEval {
  return (frame) => {
    const range = base(frame).get() as RangeValue;
    return new AccessorPlace(
      () => range[endpoint],
      (value) => {
        range[endpoint] = value;
      }
    );
  };
}

function rangeEndpoint(name: string): 'start' | 'end' {
  if (name === 'start' || name === 'end') return name;
  throw new Error(`Unknown range endpoint ${name}`);
}

function derefPlace(c: Compiler, expr: ExprOf<'unary'>, mutable: boolean): PlaceEval {
  const operandType = withoutPin(expr.operand.ty!);
  if (operandType.kind === 'adt' && (operandType.def.builtin === 'ConstPtr' || operandType.def.builtin === 'MutPtr')) {
    const operand = c.value(expr.operand);
    return (frame) => pointee(derefAll(operand(frame)) as RawPtr, expr.span);
  }
  if (derefOnce(c.program, operandType)?.kind === 'user') {
    if (!mutable) {
      const read = c.read(expr);
      return (frame) => asPlace(read(frame));
    }
    // A smart pointer a call gives (`*c.borrow()`) goes when the statement ends, or with the variable a `let` extends
    // it to.
    const base = dropsBorrowedTemporary(c, expr.operand, compilePlace(c, expr.operand)) as PlaceEval;
    const call = userDerefCall(c, operandType, true, expr.span);
    return (frame) => call(frame, base(frame)) as Place;
  }
  if (operandType.kind === 'ref' && operandType.mutable) {
    const operand = c.read(expr.operand);
    return (frame) => operand(frame) as Place;
  }
  if (operandType.kind === 'ref') {
    const operand = c.read(expr.operand);
    return (frame) => readOnlyPlace(operand(frame));
  }
  // A Box is its value; one a call gives (`*boxed()`) goes when the statement ends, with what is not moved out of it.
  return dropsBorrowedTemporary(c, expr.operand, compilePlace(c, expr.operand, mutable)) as PlaceEval;
}

/** The place an index reads into; a temporary indexed mutably (`&mut make_vec()[0]`) goes when its statement ends. */
function indexedPlace(c: Compiler, operand: Expr, derefs: Derefs, mutable: boolean): PlaceEval {
  const through = placeThrough(c, operand, derefs, mutable);
  // Only a value reached without a guard's or reference's deref is the temporary it is dropped as, as for fields.
  const owned = derefs.every((kind) => kind === 'own');
  return mutable && owned ? (dropsBorrowedTemporary(c, operand, through) as PlaceEval) : through;
}

function indexPlace(c: Compiler, expr: ExprOf<'index'>, mutable: boolean): PlaceEval {
  const res = c.annotations.indexes.get(expr);
  if (!res) throw new Error('Unresolved index');
  if (res.container === 'user' && !mutable) {
    const read = compileIndex(c, expr);
    return (frame) => asPlace(read(frame));
  }
  const base = indexedPlace(c, expr.operand, res.derefs, mutable);
  const index = c.value(expr.index);
  const span = res.overloaded || res.range ? expr.bracketSpan : expr.span;
  if (res.container === 'user') return userIndexCall(c, expr, res, 'IndexMut', 'index_mut', base) as PlaceEval;
  if (res.container === 'map') {
    const read = mapEntryAt(c, expr, index, span);
    return (frame) => new ElementPlace(read(frame), 1);
  }
  if (res.range) {
    if (res.container === 'str') return strRangePlace(c, base, index, span);
    const read = sliceRangeIndex(base, index, span);
    return (frame) => new CellPlace(read(frame));
  }
  return (frame) => {
    const place = base(frame);
    const container = place.get();
    return frame.runtime.withRoots([container], () => {
      const position = index(frame) as bigint;
      const length = sliceLength(container);
      if (position >= length)
        throw new RustPanic(indexPanic(res.container, length, position), frame.trackedCaller ?? span);
      const { base: array, start } = sliceBase(container);
      return new ElementPlace(array, start + Number(position), temporaryOwner(place));
    });
  };
}

function strRangePlace(c: Compiler, base: PlaceEval, index: Eval, span: Span): PlaceEval {
  return (frame) => {
    const owner = base(frame);
    const text = textOf(owner);
    const range = index(frame) as RangeValue | undefined;
    const part = c.support.strSlice(text, range, frame.trackedCaller ?? span);
    const offset = Number(range?.sliceStart() ?? 0n);
    const start = offset === 0 ? 0 : decodeUtf8(new TextEncoder().encode(text).subarray(0, offset)).length;
    const end = start + part.length;
    return new AccessorPlace(
      () => textOf(owner).slice(start, end),
      (value) => {
        const whole = textOf(owner);
        const updated = whole.slice(0, start) + textOf(value) + whole.slice(end);
        owner.set(madeString(updated, stringCapacity(owner)));
      }
    );
  };
}

/** A type, or for a `Pin<P>` the pointer `P`, which the `Pin` is at run time. */
export function withoutPin(type: Type): Type {
  const t = normalize(shallow(type));
  return t.kind === 'adt' && t.def.builtin === 'Pin' ? normalize(shallow(t.args[0])) : t;
}

function temporaryOwner(place: Place): CellPlace | ElementPlace | undefined {
  return place instanceof CellPlace || place instanceof ElementPlace ? place : undefined;
}

/** The place an operand reaches through derefs: through `&mut` references and owners (`Box`, `Vec`, `String`). */
export function placeThrough(c: Compiler, operand: Expr, derefs: Derefs, mutable = true): PlaceEval {
  if (derefs.includes('ref') || (!mutable && derefs.includes('user'))) {
    // Through a shared reference, or a `Deref` only read, only reads happen, so a place over the value serves.
    const read = valueThrough(c, operand, derefs);
    return (frame) => readOnlyPlace(read(frame));
  }
  const base = compilePlace(c, operand, mutable);
  if (!derefs.includes('mutRef') && !derefs.includes('user')) return base;
  const calls = userDerefs(c, operand, derefs, true);
  return (frame) => {
    let place = base(frame);
    for (const [index, step] of derefs.entries()) {
      if (step === 'mutRef') place = place.get() as Place;
      else if (step === 'user') place = calls[index]!(frame, place) as Place;
    }
    return place;
  };
}

/** For each `user` step of derefs, the call of the program's `deref` (or `deref_mut`) on the value it derefs. */
function userDerefs(
  c: Compiler,
  operand: Expr,
  derefs: Derefs,
  mutable: boolean
): (((frame: Frame, value: Value) => Value) | undefined)[] {
  let type = operand.ty!;
  return derefs.map((step) => {
    const self = type;
    type = derefOnce(c.program, type)?.type ?? type;
    return step === 'user' ? userDerefCall(c, self, mutable, operand.span) : undefined;
  });
}

export function userDerefCall(
  c: Compiler,
  self: Type,
  mutable: boolean,
  span: Span
): (frame: Frame, value: Value) => Value {
  const fn = c.program.traitDef(mutable ? 'DerefMut' : 'Deref').methods.get(mutable ? 'deref_mut' : 'deref')!;
  const declared = normalize(shallow(self));
  const type = runtimeType(declared);
  if (declared.kind !== 'param')
    return (frame, value) => c.support.callFn(fn, [type(frame)], [value], undefined, span, frame);
  // A type parameter derefs as the type it stands for in the running frame does: a `Box` is its value, a reference
  // what it points to, and the rest call their `Deref` impl.
  return (frame, value) => {
    const t = normalize(shallow(type(frame)));
    const kind = derefOnce(c.program, t)?.kind;
    if (kind === 'user') return c.support.callFn(fn, [t], [value], undefined, span, frame);
    if (!mutable || kind === 'own') return value;
    return kind === 'mutRef' ? ((value as Place).get() as Place) : readOnlyPlace((value as Place).get());
  };
}

/** A place over what `read` gives, for code that only reads it. */
export function readPlace(read: Eval): PlaceEval {
  return (frame) => readOnlyPlace(read(frame));
}

/** What a `deref` or `index` call gives: a place for `&mut`, and for `&` the value, read only through its place. */
function asPlace(value: Value): Place {
  return isPlace(value) ? value : readOnlyPlace(value);
}

function readOnlyPlace(value: Value): Place {
  return new AccessorPlace(
    () => value,
    () => {}
  );
}

/** An operand's value after derefs, reading through `&mut` references. */
export function valueThrough(c: Compiler, operand: Expr, derefs: Derefs, temporary = false): Eval {
  // An operand no variable holds (`make().0`, `vec![..][0]`, `[x].len()`) is a temporary, which goes later.
  const read = temporary ? dropsBorrowedTemporary(c, operand, c.read(operand)) : c.read(operand);
  if (!derefs.includes('mutRef') && !derefs.includes('user')) return read;
  const calls = userDerefs(c, operand, derefs, false);
  return (frame) => {
    let value = read(frame);
    for (const [index, step] of derefs.entries()) {
      if (step === 'mutRef') value = (value as Place).get();
      else if (step === 'user') value = calls[index]!(frame, derefAll(value));
    }
    return value;
  };
}

export function compileField(c: Compiler, expr: ExprOf<'field'>): Eval {
  const field = c.annotations.fields.get(expr);
  if (!field) throw new Error('Unresolved field');
  const base = valueThrough(c, expr.operand, field.derefs, true);
  const { index } = field;
  if (field.range) {
    const endpoint = rangeEndpoint(expr.name);
    return (frame) => (base(frame) as RangeValue)[endpoint];
  }
  const union = unionFields(expr);
  if (union) return (frame) => readUnionField((base(frame) as StructValue).fields, union, index, expr.span);
  return (frame) => {
    const owner = base(frame);
    if (Array.isArray(owner)) return owner[index];
    return (owner as StructValue).fields[index];
  };
}

export function unionFields(expr: ExprOf<'field'>): Type[] | undefined {
  let t = normalize(shallow(expr.operand.ty!));
  while (t.kind === 'ref') t = normalize(shallow(t.target));
  if (t.kind !== 'adt' || !t.def.isUnion) return undefined;
  const subst = new Map(t.def.params.map((param, index) => [param, t.args[index]]));
  return t.def.variants[0].fields.map((field) => resolve(substitute(field.type, subst), true));
}

/** A union's field, reading the bytes another field wrote as its type. */
function readUnionField(fields: Value[], types: Type[], index: number, span: Span): Value {
  if (fields[index] !== MOVED) return fields[index];
  const written = fields.findIndex((value) => value !== MOVED);
  if (written === -1) throw new RustPanic('共用体のフィールドに値がありません。', span);
  const bytes = bytesOf(fields[written], types[written]);
  const value = bytes && valueOfBytes(bytes, types[index]);
  if (value === undefined) {
    throw new UnsupportedAtRun('共用体の別のフィールドとして読むことは、この採点環境では使えません。', span);
  }
  return value;
}

/**
 * Writes a union's field, which the union holds as the only field with a value. Where a larger field holds the bytes
 * the new value leaves (writing a `u8` over a `u32`), that field keeps them with the new ones, as its value.
 */
function setUnionField(fields: Value[], types: Type[], index: number, value: Value): void {
  const written = fields.findIndex((field) => field !== MOVED);
  const kept =
    written === -1 || written === index
      ? undefined
      : overwrittenBytes(fields[written], types[written], value, types[index]);
  fields.fill(MOVED);
  if (kept === undefined) fields[index] = value;
  else fields[written] = kept;
}

function overwrittenBytes(old: Value, oldType: Type, value: Value, type: Type): Value | undefined {
  const bytes = bytesOf(old, oldType);
  const written = bytesOf(value, type);
  if (!bytes || !written || written.length >= bytes.length) return undefined;
  bytes.set(written);
  return valueOfBytes(bytes, oldType);
}

export function compileIndex(c: Compiler, expr: ExprOf<'index'>): Eval {
  const res = c.annotations.indexes.get(expr);
  if (!res) throw new Error('Unresolved index');
  const base = valueThrough(c, expr.operand, res.derefs, true);
  const index = c.value(expr.index);
  if (res.container === 'user') return userIndexCall(c, expr, res, 'Index', 'index', base);
  // A range goes through the `Index` impls, which report their panics at the `[`, as `Vec`'s indexes do.
  const span = res.overloaded || res.range ? expr.bracketSpan : expr.span;
  if (res.container === 'map') {
    const read = mapEntryAt(c, expr, index, span);
    return (frame) => read(frame)[1];
  }
  if (res.range) {
    if (res.container === 'str') return strRangeIndex(c, base, index, span);
    // A read derefs through the program's `Deref`, not `DerefMut`, which the type may not implement.
    const owner = res.derefs.includes('user') ? readPlace(base) : placeThrough(c, expr.operand, res.derefs);
    return sliceRangeIndex(owner, index, span);
  }
  return (frame) => {
    const container = base(frame);
    return frame.runtime.withRoots([container], () => {
      const position = index(frame) as bigint;
      const length = sliceLength(container);
      if (position >= length)
        throw new RustPanic(indexPanic(res.container, length, position), frame.trackedCaller ?? span);
      return sliceGet(container, Number(position));
    });
  };
}

/**
 * `x[i]` by the program's `Index` impl, `*x.index(i)`, or, where it is written to, `*x.index_mut(i)`, whose `&mut`
 * result is the place.
 */
function userIndexCall(
  c: Compiler,
  expr: ExprOf<'index'>,
  res: IndexRes,
  traitName: 'Index' | 'IndexMut',
  method: string,
  base: Eval
): Eval {
  const fn = c.program.traitDef(traitName).methods.get(method)!;
  const [self, indexType] = res.implTypes!;
  const typeArgs = [runtimeType(self), runtimeType(indexType)];
  const index = c.value(expr.index);
  const callRow = expr.span.row;
  return (frame) => {
    const values = evaluateValues(frame, [base, index]);
    return c.support.callFn(
      fn,
      typeArgs.map((arg) => arg(frame)),
      values,
      callRow,
      expr.bracketSpan,
      frame
    );
  };
}

function mapEntryAt(c: Compiler, expr: ExprOf<'index'>, index: Eval, span: Span): (frame: Frame) => [Value, Value] {
  const res = c.annotations.indexes.get(expr)!;
  const base = valueThrough(c, expr.operand, res.derefs);
  const keyType = runtimeType(expr.index.ty!);
  return (frame) => {
    const map = base(frame) as MapValue;
    return frame.runtime.withRoots([map], () => {
      const key = index(frame);
      return frame.runtime.withRoots([key], () => {
        const entry = map.entries.get(map.entries.key(keyType(frame), key));
        if (!entry) throw new RustPanic('no entry found for key', frame.trackedCaller ?? span);
        return entry;
      });
    });
  };
}

function strRangeIndex(c: Compiler, base: Eval, index: Eval, span: Span): Eval {
  return (frame) => {
    const container = base(frame);
    return frame.runtime.withRoots([container], () => {
      const range = index(frame) as RangeValue | undefined;
      return c.support.strSlice(textOf(container), range, frame.trackedCaller ?? span);
    });
  };
}

function sliceRangeIndex(base: PlaceEval, index: Eval, span: Span): Eval {
  return (frame) => {
    const place = base(frame);
    const container = place.get();
    return frame.runtime.withRoots([container], () => {
      const range = index(frame) as RangeValue | undefined;
      return sliceRange(container, range, frame.trackedCaller ?? span, temporaryOwner(place));
    });
  };
}

/** `&v[a..b]`: a window on a slice, panicking as Rust does when the range is out of order or bounds. */
export function sliceRange(container: Value, range: RangeValue | undefined, span: Span, owner?: Place): SliceView {
  const length = sliceLength(container);
  const start = range?.sliceStart() ?? 0n;
  const end = range?.sliceEnd() ?? BigInt(length);
  if (start > length) {
    throw new RustPanic(`range start index ${start} out of range for slice of length ${length}`, span);
  }
  if (start > end) throw new RustPanic(`slice index starts at ${start} but ends at ${end}`, span);
  if (end > length) {
    const index = range?.inclusive ? (range.end as bigint) : end;
    throw new RustPanic(`range end index ${index} out of range for slice of length ${length}`, span);
  }
  const { base, start: offset } = sliceBase(container);
  return new SliceView(
    base,
    offset + Number(start),
    offset + Number(end),
    owner ?? (container instanceof SliceView ? container.owner : undefined)
  );
}

/** The message of an index past the end; `VecDeque`'s says less. */
function indexPanic(container: string | undefined, length: number, index: bigint): string {
  if (container === 'vecDeque') return 'out of bounds access';
  return `index out of bounds: the len is ${length} but the index is ${index}`;
}

/** The place a raw pointer points to; following a null pointer panics, as debug builds check. */
export function pointee(pointer: RawPtr, span: Span): Place {
  const { place } = pointer;
  if (!place) throw new RustPanic('null pointer dereference occurred', span);
  // A pointer one past an array's end may be formed, but not read or written through.
  const outside = place instanceof ElementPlace && (place.index < 0 || place.index >= place.array.length);
  if (outside || place instanceof PastEndPlace) {
    throw new RustPanic('ポインタが配列の外を指しました（未定義の動作です）。', span);
  }
  return place;
}
