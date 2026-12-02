import type { Expr, FormatArgs, FormatPiece, MacroCall, Span } from './ast';
import { stringByteLength, stringCapacity, StringGrowth } from './capacity';
import type { Compiler, Eval, PlaceEval } from './compiler';
import { derefAll, dropEvaluated, evaluateValues, stringish, withEvaluatedValues } from './compilerCommon';
import { compilePatternInput, takesWhole } from './compilerPatterns';
import { borrowedOperand, dropsBorrowedTemporary } from './compilerTemporaries';
import type { WriteChunk } from './debugText';
import { type Spec, UnsupportedFormat } from './fmt';
import { normalize } from './infer';
import type { Program } from './items';
import { allocVecElements } from './natives/capacityNatives';
import { appendByteValues, writeTarget, writeToStream, writtenType } from './natives/io';
import { sizeOf } from './natives/layout';
import { dynHeld } from './natives/strings';
import { cloneValue, valuesEqual, withPartialClone } from './ops';
import { FmtFailure, type Frame, isProgramPanic, RustPanic, UnsupportedAtRun, writtenText } from './runtime';
import { runtimeType } from './runtimeTypes';
import { outputStream, resolve, shallow, type Type, typeToString } from './types';
import { utf8Bytes, utf8Length } from './utf8';
import {
  BorrowGuard,
  type BufferedWriter,
  DynValue,
  EnumValue,
  type FormatterValue,
  isPlace,
  type Place,
  StructValue,
  textOf,
  UNIT_VALUE,
  type Value,
} from './values';

type FormatEval = (frame: Frame, write?: WriteChunk) => string;

type Macro<K extends MacroCall['kind']> = Extract<MacroCall, { kind: K }>;

/** Where std panics when an impl's error reaches `println!` (its `io::Write`) and `format!`. */
const IO_WRITE_FAILURE = {
  message: 'a formatting trait implementation returned an error when the underlying stream did not',
  location: 'core/src/io/write.rs:411:17',
};
const FORMAT_FAILURE = {
  message: 'a formatting trait implementation returned an error when the underlying stream did not: Error',
  location: 'alloc/src/fmt.rs:657:14',
};

const MACROS: { [K in MacroCall['kind']]: (c: Compiler, macro: Macro<K>, span: Span) => Eval } = {
  print: printMacro,
  format: formatMacro,
  write: writeMacro,
  panic: panicMacro,
  assert: assertMacro,
  assertEq: assertEqMacro,
  vec: vecMacro,
  vecRepeat: vecRepeatMacro,
  matches: matchesMacro,
  dbg: dbgMacro,
};

export function compileMacro(c: Compiler, expr: Expr, macro: MacroCall): Eval {
  return (MACROS[macro.kind] as (c: Compiler, macro: MacroCall, span: Span) => Eval)(c, macro, expr.span);
}

function matchesMacro(c: Compiler, macro: Macro<'matches'>): Eval {
  const input = compilePatternInput(c, macro.value, [macro.pattern]);
  const matcher = c.compileMatcher(macro.pattern);
  const slots = c.patternSlots(macro.pattern);
  const takeAll = takesWhole(c, macro.value, macro.pattern);
  return (frame) => {
    const { value, place } = input(frame);
    return frame.runtime.withRoots([place], () =>
      frame.withinScope(slots, () => {
        const matched = matcher(frame, value, () => place);
        if (matched) takeAll?.(frame);
        return matched;
      })
    );
  };
}

function formatMacro(c: Compiler, macro: Macro<'format'>): Eval {
  const pieces = foldFormatPieces(macro.format);
  const format = compileFormat(c, macro.format, pieces);
  const literalSize = pieces.reduce((length, piece) => length + (typeof piece === 'string' ? utf8Length(piece) : 0), 0);
  const placeholders = pieces.some((piece) => typeof piece !== 'string');
  const estimate = !placeholders
    ? literalSize
    : typeof pieces[0] !== 'string' && literalSize < 16
      ? 0
      : literalSize * 2;
  // `format!` expands to a block (`{ let res = fmt::format(..); res }`), so its arguments' temporaries go when it
  // returns, not with the enclosing statement as `println!`'s do.
  return (frame) => {
    const mark = frame.runtime.liveGuards.length;
    try {
      const growth = new StringGrowth(estimate);
      const text = formatOrPanic(format, frame, FORMAT_FAILURE, (chunk) => growth.write(chunk));
      return growth.finish(text);
    } catch (error) {
      frame.runtime.noteLeaving(error);
      throw error;
    } finally {
      frame.runtime.releaseGuards(frame, mark);
    }
  };
}

function printMacro(c: Compiler, macro: Macro<'print'>): Eval {
  const format = macro.format ? compileFormat(c, macro.format) : () => '';
  const newline = macro.newline ? '\n' : '';
  const stream = macro.stream;
  return (frame) => {
    writeFormattedStream(frame, format, stream, newline, { row: 0, col: 0 });
    return UNIT_VALUE;
  };
}

function writeMacro(c: Compiler, macro: Macro<'write'>): Eval {
  // `write!` borrows its destination mutably, so a temporary one goes, flushing what it buffers, when the statement ends.
  const target = dropsBorrowedTemporary(c, macro.target, c.read(macro.target));
  // As rustc does, `writeln!` appends its newline to the format string, so the newline reaches the writer with the
  // trailing literal, which decides where a `BufWriter` flushes.
  const formatArgs =
    macro.format && macro.newline
      ? { ...macro.format, pieces: withTrailingNewline(macro.format.pieces) }
      : macro.format;
  const format = formatArgs ? compileFormat(c, formatArgs) : () => '';
  const newline = macro.newline && !macro.format ? '\n' : '';
  const targetType = normalize(shallow(macro.target.ty!));
  const { type: written } = c.annotations.writers.get(macro.target)!;
  if (written.kind === 'adt' && written.def.builtin === 'String') {
    const throughRef = targetType.kind === 'ref' && macro.target.kind !== 'ref';
    return writeString(c, macro.target, target, throughRef, format, newline);
  }
  const stream = outputStream(written);
  if (stream) return writeStream(c, macro, target, format, stream, newline);
  const file = writeTarget(written);
  if (file) return writeFile(c.program, target, format, newline, file, macro.target.span);
  if (written.kind === 'dyn' || written.kind === 'param') {
    const destination = macro.target.kind === 'ref' ? macro.target.operand : macro.target;
    const place = dropsBorrowedTemporary(c, destination, c.place(destination)) as PlaceEval;
    return writeAbstract(c.program, place, written, { format, newline, span: macro.target.span });
  }
  return writeFormatter(c.program, target, format, newline);
}

function withTrailingNewline(pieces: FormatPiece[]): FormatPiece[] {
  const last = pieces.at(-1);
  return typeof last === 'string' ? [...pieces.slice(0, -1), `${last}\n`] : [...pieces, '\n'];
}

function writeFormatter(program: Program, target: Eval, format: FormatEval, newline: string): Eval {
  return (frame) => {
    const value = writerOf(target(frame)) as FormatterValue;
    const { text, failed } = formatPartly(format, frame, value.writeChunk);
    const written = text + (failed ? '' : newline);
    frame.runtime.allocateString(value.text.length + written.length, written.length);
    if (!failed && newline) value.writeChunk?.(newline);
    value.text += written;
    return writeResult(program, failed);
  };
}

function writeFile(
  program: Program,
  target: Eval,
  format: FormatEval,
  newline: string,
  kind: WriterKind,
  span: Span
): Eval {
  const text = { format, newline, span };
  return (frame) => writeToFile(program, writerOf(target(frame)), kind, frame, text);
}

type WriterKind = NonNullable<ReturnType<typeof writeTarget>>;

/** What a `write!` writes: its formatted text and the newline `writeln!` adds, for the macro at `span`. */
interface WrittenText {
  format: FormatEval;
  newline: string;
  span: Span;
}

function writeToFile(program: Program, writer: Value, kind: WriterKind, frame: Frame, formatted: WrittenText): Value {
  const { format, newline, span } = formatted;
  const sink = fileSink(program, writer, kind, frame, span);
  const error = writeChunks(sink, format, frame, newline, span);
  return error ? new EnumValue(program.adtDef('Result'), 1, [error]) : writeResult(program, false);
}

function fileSink(
  program: Program,
  writer: Value,
  kind: WriterKind,
  frame: Frame,
  span: Span
): (chunk: string) => Value | undefined {
  if (kind === 'bytes') {
    return (chunk: string): undefined => {
      appendByteValues(writer, utf8Bytes(chunk, frame.runtime));
      return undefined;
    };
  }
  return kind === 'buffered'
    ? (chunk: string) => (writer as BufferedWriter).write(new TextEncoder().encode(chunk))
    : (chunk: string) => writeToStream(program, writer, chunk, span);
}

function writeAbstract(program: Program, place: PlaceEval, writer: Type, text: WrittenText): Eval {
  const { format, newline, span } = text;
  const declared = writer.kind === 'dyn' ? undefined : runtimeType(writer);
  return (frame) => {
    const destination = place(frame);
    let value = writerOf(destination);
    let t = declared ? writtenType(declared(frame)) : writer;
    while (t.kind !== 'opaque' && value instanceof DynValue)
      [t, value] = [writtenType(value.type), writerOf(value.value)];
    if (t.kind === 'adt' && t.def.builtin === 'String') {
      return writeIntoString(program, stringPlace(destination), format, frame, newline);
    }
    const stream = outputStream(t);
    if (stream) {
      writeFormattedStream(frame, format, stream, newline, span);
      return writeResult(program, false);
    }
    const file = writeTarget(t);
    if (file) return writeToFile(program, value, file, frame, text);
    throw new UnsupportedAtRun(`${typeToString(t)} への write! は、この採点環境では使えません。`, span);
  };
}

/** The writer a `write!` target holds, through the guard of a lock or a `RefCell` it is reached by. */
function writerOf(target: Value): Value {
  let value = derefAll(target);
  while (value instanceof BorrowGuard) value = derefAll(value.cell.value);
  return value;
}

/** Writes to a `BufWriter` piece by piece, as `write_fmt` does, which decides when its buffer fills. */
function writeChunks(
  sink: (chunk: string) => Value | undefined,
  format: FormatEval,
  frame: Frame,
  newline: string,
  span: Span
): Value | undefined {
  let error: Value | undefined;
  const write = (chunk: string): void => {
    if (!chunk) return;
    error = sink(chunk);
    if (error) throw new FmtFailure('');
  };
  const { failed } = formatPartly(format, frame, write);
  // A formatter that fails while the writer does not makes `write_fmt` panic.
  if (failed && !error) throw new RustPanic(IO_WRITE_FAILURE.message, span, IO_WRITE_FAILURE.location);
  return error ?? (newline ? sink(newline) : undefined);
}

function writeStream(
  c: Compiler,
  macro: Macro<'write'>,
  target: Eval,
  format: FormatEval,
  stream: 'stdout' | 'stderr',
  newline: string
): Eval {
  return (frame) => {
    target(frame);
    writeFormattedStream(frame, format, stream, newline, macro.target.span);
    return writeResult(c.program, false);
  };
}

function writeFormattedStream(
  frame: Frame,
  format: FormatEval,
  stream: 'stdout' | 'stderr',
  newline: string,
  span: Span
): void {
  const { failed } = formatPartly(format, frame, (chunk) => frame.runtime.write(stream, chunk));
  if (failed) throw new RustPanic(IO_WRITE_FAILURE.message, span, IO_WRITE_FAILURE.location);
  if (newline) frame.runtime.write(stream, newline);
}

/** `write!` to a `String`, which it reaches through the `&mut` reference it is given or as a place. */
function writeString(
  c: Compiler,
  targetExpr: Expr,
  target: Eval,
  throughRef: boolean,
  format: FormatEval,
  newline: string
): Eval {
  const place = c.place(targetExpr.kind === 'ref' ? targetExpr.operand : targetExpr);
  const { program } = c;
  return (frame) =>
    writeIntoString(program, stringPlace(throughRef ? (target(frame) as Place) : place(frame)), format, frame, newline);
}

/** Appends a `write!`'s text to the `String` at a place, growing its capacity as `String` does. */
function writeIntoString(program: Program, p: Place, format: FormatEval, frame: Frame, newline: string): Value {
  const before = textOf(p);
  const growth = new StringGrowth(stringCapacity(p), stringByteLength(p));
  let written = '';
  const append = (chunk: string): void => {
    frame.runtime.allocateString(before.length + written.length + chunk.length, chunk.length);
    growth.write(chunk);
    written += chunk;
  };
  try {
    const { failed } = formatPartly(format, frame, append);
    if (!failed && newline) append(newline);
    growth.store(p, before + written);
    return writeResult(program, failed);
  } catch (error) {
    if (isProgramPanic(error) && written) growth.store(p, before + written);
    throw error;
  }
}

/**
 * The place of the `String` a `write!` target holds, through a reference to it, a `dyn Write` or a lock's or a
 * `RefCell`'s guard.
 */
function stringPlace(target: Place): Place {
  let place = target;
  for (;;) {
    const value = place.get();
    if (value instanceof BorrowGuard) place = value.place();
    else if (isPlace(value)) place = value;
    else if (value instanceof DynValue && isPlace(value.value)) place = value.value;
    else if (value instanceof DynValue) return dynHeld(place);
    else return place;
  }
}

function writeResult(program: Program, failed: boolean): Value {
  if (failed) return new EnumValue(program.adtDef('Result'), 1, [new StructValue(program.adtDef('FmtError'), [])]);
  return new EnumValue(program.adtDef('Result'), 0, [UNIT_VALUE]);
}

function panicMacro(c: Compiler, macro: Macro<'panic'>, span: Span): Eval {
  const format = macro.format ? compileFormat(c, macro.format) : undefined;
  const name = macro.name;
  return (frame) => {
    throw new RustPanic(panicMessage(name, format && writtenText(() => format(frame))), frame.trackedCaller ?? span);
  };
}

function panicMessage(name: string, text: string | undefined): string {
  if (name === 'panic') return text ?? 'explicit panic';
  const message =
    name === 'unreachable'
      ? 'internal error: entered unreachable code'
      : name === 'todo'
        ? 'not yet implemented'
        : 'not implemented';
  return text === undefined ? message : `${message}: ${text}`;
}

function assertMacro(c: Compiler, macro: Macro<'assert'>, span: Span): Eval {
  const cond = c.value(macro.cond);
  const format = macro.format ? compileFormat(c, macro.format) : undefined;
  const source = macro.text;
  return (frame) => {
    if (!(cond(frame) as boolean)) {
      throw new RustPanic(
        format ? writtenText(() => format(frame)) : `assertion failed: ${source}`,
        frame.trackedCaller ?? span
      );
    }
    return UNIT_VALUE;
  };
}

function assertEqMacro(c: Compiler, macro: Macro<'assertEq'>, span: Span): Eval {
  const left = borrowedOperand(c, macro.left, c.read(macro.left));
  const right = borrowedOperand(c, macro.right, c.read(macro.right));
  const leftStatic = resolve(macro.left.ty!, true);
  const leftType = runtimeType(leftStatic);
  const rightType = runtimeType(macro.right.ty!);
  const eqType = runtimeType(stringish(leftStatic) ?? leftStatic);
  const format = macro.format ? compileFormat(c, macro.format) : undefined;
  const { equal } = macro;
  const operands = [left, right];
  return (frame) =>
    withEvaluatedValues(frame, operands, ([a, b]) => {
      if (valuesEqual(eqType(frame), a, b, rightType(frame)) !== equal) {
        const spec = debugSpec(false);
        // The panic's message is what was written of it before a formatting impl failed.
        const text = writtenText(() => {
          const failed = `assertion \`left ${equal ? '==' : '!='} right\` failed`;
          const head = format ? withWritten(`${failed}: `, () => format(frame)) : failed;
          const l = withWritten(`${head}\n  left: `, () =>
            c.support.formatter.debug(a, leftType(frame), spec, undefined)
          );
          return withWritten(`${l}\n right: `, () => c.support.formatter.debug(b, rightType(frame), spec, undefined));
        });
        throw new RustPanic(text, frame.trackedCaller ?? span);
      }
      return UNIT_VALUE;
    });
}

function vecMacro(c: Compiler, macro: Macro<'vec'>): Eval {
  const elems = macro.elems.map((elem) => c.value(elem));
  return (frame) => {
    frame.runtime.allocate(elems.length);
    return evaluateValues(frame, elems);
  };
}

function vecRepeatMacro(c: Compiler, macro: Macro<'vecRepeat'>, span: Span): Eval {
  const value = c.value(macro.value);
  const count = c.value(macro.count);
  const elemType = runtimeType(macro.value.ty!);
  const operands = [value, count];
  return (frame) =>
    withEvaluatedValues(frame, operands, ([item, n]) => {
      const { runtime } = frame;
      const type = elemType(frame);
      return withPartialClone(
        () => type,
        false,
        (items) => {
          try {
            const size = sizeOf(type, { interp: c.support, runtime, span });
            const length = allocVecElements({ runtime, span }, 0, n as bigint, size);
            runtime.spend(Math.ceil(length / 16));
            fillRepeatedVec(items, item, type, length);
          } catch (error) {
            dropEvaluated(frame, error, { values: [item] }, [{ index: 0, read: value }]);
            throw error;
          }
          if (items.length === 0) runtime.dropper?.drop(item, type);
          return items;
        }
      );
    });
}

function fillRepeatedVec(items: Value[], seed: Value, type: Type, length: number): void {
  for (let index = 1; index < length; index++) items.push(cloneValue(type, seed));
  if (length > 0) items.push(seed);
}

function dbgMacro(c: Compiler, macro: Macro<'dbg'>, span: Span): Eval {
  const label = `[src/main.rs:${span.row + 1}:${span.col}]`;
  const args = macro.args.map((arg, index) => {
    const value = c.value(arg);
    const type = runtimeType(arg.ty!);
    return (frame: Frame): Value => {
      const item = value(frame);
      const { runtime } = frame;
      const prefix = `${label} ${macro.texts[index]} = `;
      try {
        const shown = runtime.withRoots([item], () =>
          runtime.withActiveBorrows([item], () => c.support.formatter.debug(item, type(frame), debugSpec(true), 0))
        );
        runtime.write('stderr', `${prefix}${shown}\n`);
      } catch (error) {
        if (!(error instanceof FmtFailure)) throw error;
        // `dbg!` writes to standard error, whose writer panics for an impl's error as `println!`'s does.
        runtime.write('stderr', prefix + error.written);
        throw new RustPanic(IO_WRITE_FAILURE.message, { row: 0, col: 0 }, IO_WRITE_FAILURE.location);
      }
      return item;
    };
  });
  if (args.length === 0) {
    return (frame) => {
      frame.runtime.write('stderr', `${label}\n`);
      return UNIT_VALUE;
    };
  }
  return (frame) => withEvaluatedValues(frame, args, (values) => (values.length === 1 ? values[0] : values));
}

function debugSpec(alternate: boolean): Spec {
  return {
    fill: ' ',
    align: undefined,
    sign: undefined,
    alternate,
    zero: false,
    width: undefined,
    precision: undefined,
  };
}

function foldFormatPieces(format: FormatArgs): FormatPiece[] {
  const pieces: FormatPiece[] = [];
  for (const part of format.pieces) {
    const piece = typeof part === 'string' ? part : (plainPlaceholder(part, format.args[part.arg]) ?? part);
    const previous = pieces.at(-1);
    if (typeof previous === 'string' && typeof piece === 'string') pieces[pieces.length - 1] = previous + piece;
    else if (piece !== '') pieces.push(piece);
  }
  return pieces;
}

function plainPlaceholder(part: Exclude<FormatPiece, string>, arg: Expr): string | undefined {
  if (
    part.trait !== 'display' ||
    part.width ||
    part.precision ||
    part.align ||
    part.sign ||
    part.alternate ||
    part.zero
  ) {
    return undefined;
  }
  if (arg.kind === 'str' || arg.kind === 'int') return String(arg.value);
  return undefined;
}

function compileFormat(c: Compiler, format: FormatArgs, pieces = foldFormatPieces(format)): FormatEval {
  // A formatting macro borrows its arguments, so one no variable holds is a temporary that goes with the statement.
  const args = format.args.map((arg) => borrowedOperand(c, arg, c.read(arg)));
  const types = format.args.map((arg) => runtimeType(arg.ty!));
  return (frame, write) =>
    withEvaluatedValues(frame, args, (values) => {
      frame.runtime.spend();
      try {
        return c.support.formatter.format(
          pieces,
          values,
          types.map((type) => type(frame)),
          write
        );
      } catch (error) {
        if (error instanceof UnsupportedFormat) {
          throw new UnsupportedAtRun(`${error.what}は、この採点環境では使えません。`, format.span);
        }
        throw error;
      }
    });
}

function withWritten(before: string, format: () => string): string {
  try {
    return before + format();
  } catch (error) {
    if (error instanceof FmtFailure) throw new FmtFailure(before + error.written);
    throw error;
  }
}

function formatOrPanic(
  format: FormatEval,
  frame: Frame,
  failure: { message: string; location: string },
  write?: WriteChunk
): string {
  try {
    return format(frame, write);
  } catch (error) {
    if (error instanceof FmtFailure) throw new RustPanic(failure.message, { row: 0, col: 0 }, failure.location);
    throw error;
  }
}

/** Formats for `write!`, which writes what the formatting wrote before an impl's error and returns the error. */
function formatPartly(format: FormatEval, frame: Frame, write?: WriteChunk): { text: string; failed: boolean } {
  try {
    return { text: format(frame, write), failed: false };
  } catch (error) {
    if (error instanceof FmtFailure) return { text: error.written, failed: true };
    throw error;
  }
}
