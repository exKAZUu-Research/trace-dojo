import { type BuiltinAdt, outputStream, type Type } from '../types';
import {
  type BufferedWriter,
  DynValue,
  sliceItems,
  type SliceView,
  StructValue,
  UNIT_VALUE,
  type Value,
} from '../values';
import { appendByteValues, writeTarget, writeToStream, writtenText, writtenType } from './io';
import { define, deref, err, type NativeContext, ok } from './support';

define({
  'std::io::stdout': (_args, ctx) => handle(ctx, 'Stdout'),
  'std::io::stderr': (_args, ctx) => handle(ctx, 'Stderr'),
  'Stdout::lock': (_args, ctx) => handle(ctx, 'StdoutLock'),
  'Stderr::lock': (_args, ctx) => handle(ctx, 'StderrLock'),
  'std::io::Write::write': ([target, bytes], ctx) =>
    write(ctx, bytes, target, BigInt(sliceItems(deref(bytes) as Value[] | SliceView).length)),
  'std::io::Write::write_all': ([target, bytes], ctx) => write(ctx, bytes, target, UNIT_VALUE),
  'std::io::Write::flush': ([target], ctx) => {
    const writer = concreteWriter(ctx.typeArgs[0], target);
    const error = writeTarget(writer.type) === 'buffered' ? (deref(writer.value) as BufferedWriter).flush() : undefined;
    return error ? err(ctx, error) : ok(ctx, UNIT_VALUE);
  },
});

function handle(ctx: NativeContext, type: BuiltinAdt): StructValue {
  return new StructValue(ctx.interp.program.adtDef(type), [UNIT_VALUE]);
}

/** Writes bytes to a file or an output stream, giving `Ok(written)`, or the `Err` a `BufWriter` gets from its writer. */
function write(ctx: NativeContext, input: Value, writerValue: Value, written: Value): Value {
  const bytes = sliceItems(deref(input) as Value[] | SliceView);
  ctx.runtime.allocateString(bytes.length);
  const { type, value: target } = concreteWriter(ctx.typeArgs[0], writerValue);
  const kind = writeTarget(type);
  if (kind === 'buffered') {
    const error = (deref(target) as BufferedWriter).write(writtenText(bytes, ctx.span));
    return error ? err(ctx, error) : ok(ctx, written);
  }
  if (kind === 'file') {
    if (written === UNIT_VALUE && bytes.length === 0) return ok(ctx, written);
    const error = writeToStream(ctx.interp.program, target, bytes, ctx.span);
    return error ? err(ctx, error) : ok(ctx, written);
  }
  if (kind === 'bytes') {
    ctx.runtime.allocate(bytes.length);
    appendByteValues(target, bytes);
    return ok(ctx, written);
  }
  const stream = outputStream(type);
  if (!stream) throw new Error('Expected an output stream');
  ctx.runtime.writeBytes(
    stream,
    Uint8Array.from(bytes, (byte) => Number(byte as bigint))
  );
  return ok(ctx, written);
}

/** The writer a `Write` method writes into: the one a `dyn Write` holds when it runs (`&mut dyn Write` as `W`). */
function concreteWriter(type: Type, value: Value): { type: Type; value: Value } {
  const held = writtenType(type).kind === 'dyn' ? deref(value) : undefined;
  return held instanceof DynValue ? { type: held.type, value: held.value } : { type, value };
}
