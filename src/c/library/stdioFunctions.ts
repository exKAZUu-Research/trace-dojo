import type { Value } from '../arith';
import { CRuntimeError } from '../errors';
import { loaderOf, loadRecord, type NativeFunction, type Runtime, storerOf } from '../runtime';
import { CHAR_POINTER, type CType, SIZE_T, sizeOf } from '../types';
import { unsupportedMessage } from '../unsupported';
import { ERROR_NUMBERS } from './appleErrno';
import { attempt, readPath } from './files';
import { formatPrintf } from './printf';
import { Scanner } from './scanner';
import { reallocate } from './stdlibFunctions';
import { FileStream, type InputStream, parseFileMode, type Stream } from './streams';
import { errorMessage } from './stringFunctions';
import { asAddress, asNumber, asSize, bytesToText, readBytes, readCString, readRaw, writeBytes } from './support';

/** The stream a `FILE *` argument names. */
function streamOf(runtime: Runtime, value: Value | undefined): Stream {
  const address = asAddress(value);
  if (address === 0) throw new CRuntimeError('nullArgument');
  const stream = runtime.streams.get(address);
  if (stream) return stream;
  throw new CRuntimeError(
    'custom',
    runtime.streams.has(address)
      ? 'fclose で閉じたファイルを使いました。'
      : 'fopen で開いたファイル（FILE *）ではないものを渡しました。'
  );
}

/** Where a stream reads, or `undefined` after recording the failure when it only writes. */
function inputOf(runtime: Runtime, value: Value | undefined): InputStream | undefined {
  const stream = streamOf(runtime, value);
  if (!stream.input) fail(runtime, stream);
  return stream.input;
}

/** Writes bytes to a stream, giving `result`, or `failure` when the stream only reads. */
function writeTo<T>(runtime: Runtime, stream: Stream, bytes: Uint8Array | number[], result: T, failure: T): T {
  if (stream.write) stream.write(bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes));
  else if (bytes.length > 0) {
    fail(runtime, stream);
    return failure;
  }
  return result;
}

function fail(runtime: Runtime, stream: Stream): void {
  stream.hasError = true;
  runtime.errno = ERROR_NUMBERS.EBADF;
}

function putCharacter(runtime: Runtime, c: Value | undefined, stream: Stream): number {
  const byte = asNumber(c) & 0xff;
  return writeTo(runtime, stream, [byte], byte, EOF);
}

function readCharacter(runtime: Runtime, stream: Value | undefined): number {
  return inputOf(runtime, stream)?.read() ?? EOF;
}

/** The file a `FILE *` argument names, for the functions that move in a file. */
function fileOf(runtime: Runtime, value: Value | undefined, name: string): FileStream {
  const stream = streamOf(runtime, value);
  if (stream instanceof FileStream) return stream;
  throw new CRuntimeError('custom', unsupportedMessage(`標準入出力での ${name}`));
}

function printTo(stream: 'stdout' | 'argument'): NativeFunction {
  return (runtime, args, types) => {
    const offset = stream === 'argument' ? 1 : 0;
    const target = stream === 'argument' ? streamOf(runtime, args[0]) : runtime.standardStreams.stdout;
    const format = readCString(runtime, asAddress(args[offset]));
    const bytes = formatPrintf(runtime, format, args.slice(offset + 1), types.slice(offset + 1));
    return writeTo(runtime, target, bytes, bytes.length, EOF);
  };
}

export const STDIO_FUNCTIONS: Record<string, NativeFunction> = {
  printf: printTo('stdout'),
  fprintf: printTo('argument'),
  sprintf: (runtime, args, types) => {
    const bytes = formatPrintf(runtime, readCString(runtime, asAddress(args[1])), args.slice(2), types.slice(2));
    writeBytes(runtime, asAddress(args[0]), Uint8Array.from([...bytes, 0]));
    return bytes.length;
  },
  snprintf: (runtime, args, types) => {
    const bytes = formatPrintf(runtime, readCString(runtime, asAddress(args[2])), args.slice(3), types.slice(3));
    const size = asSize(args[1]);
    if (size > 0) writeBytes(runtime, asAddress(args[0]), Uint8Array.from([...bytes.slice(0, size - 1), 0]));
    return bytes.length;
  },
  puts: (runtime, [s]) => {
    runtime.output('stdout', Uint8Array.from([...readCString(runtime, asAddress(s)), 0x0a]));
    return 10;
  },
  putchar: (runtime, [c]) => putCharacter(runtime, c, runtime.standardStreams.stdout),
  fputs: (runtime, [s, stream]) => {
    const bytes = readCString(runtime, asAddress(s));
    return writeTo(runtime, streamOf(runtime, stream), bytes, bytes.length, EOF);
  },
  fputc: (runtime, [c, stream]) => putCharacter(runtime, c, streamOf(runtime, stream)),
  putc: (runtime, [c, stream]) => putCharacter(runtime, c, streamOf(runtime, stream)),
  fwrite: (runtime, [pointer, size, count, stream]) => {
    const target = streamOf(runtime, stream);
    const total = asSize(size) * asSize(count);
    // A struct may be written to a file with padding or the unused end of an array never set.
    const bytes =
      target instanceof FileStream
        ? readRaw(runtime, asAddress(pointer), total).bytes
        : readBytes(runtime, asAddress(pointer), total);
    return writeTo(runtime, target, bytes, BigInt(total === 0 ? 0 : asSize(count)), 0n);
  },
  fflush: (runtime, [stream]) => {
    if (asAddress(stream) === 0) runtime.flushStreams();
    else streamOf(runtime, stream).flush();
    return 0;
  },
  setbuf: (runtime, [stream]) => {
    requireStandardStream(runtime, stream, 'setbuf');
    return;
  },
  setvbuf: (runtime, [stream]) => {
    requireStandardStream(runtime, stream, 'setvbuf');
    return 0;
  },
  perror: (runtime, [s]) => {
    const address = asAddress(s);
    const prefix = address === 0 ? [] : [...readCString(runtime, address)];
    const message = new TextEncoder().encode(errorMessage(runtime.errno));
    const head = prefix.length > 0 ? [...prefix, 0x3a, 0x20] : [];
    runtime.output('stderr', Uint8Array.from([...head, ...message, 0x0a]));
    return;
  },
  sscanf: (runtime, args, types) =>
    new Scanner(
      runtime,
      readCString(runtime, asAddress(args[0])),
      readCString(runtime, asAddress(args[1])),
      args.slice(2),
      types.slice(2)
    ).scan(),
  scanf: (runtime, args, types) => scanInput(runtime, runtime.standardStreams.stdin.input, args, types),
  fscanf: (runtime, args, types) => scanInput(runtime, inputOf(runtime, args[0]), args.slice(1), types.slice(1)),
  getchar: (runtime) => runtime.standardStreams.stdin.input?.read() ?? EOF,
  getc: (runtime, [stream]) => readCharacter(runtime, stream),
  fgetc: (runtime, [stream]) => readCharacter(runtime, stream),
  ungetc: (runtime, [c, stream]) => {
    const { input } = streamOf(runtime, stream);
    if (!input || asNumber(c) === EOF) return EOF;
    const byte = asNumber(c) & 0xff;
    input.unread(byte);
    return byte;
  },
  getline: (runtime, [line, capacity, stream]) =>
    getLine(runtime, asAddress(line), asAddress(capacity), streamOf(runtime, stream)),
  fgets: (runtime, [buffer, size, stream]) => {
    const count = asNumber(size);
    const input = inputOf(runtime, stream);
    if (!input || count <= 0) return 0;
    const line = input.readLine(count - 1);
    if (line.length === 0 && count > 1) return 0;
    writeBytes(runtime, asAddress(buffer), Uint8Array.from([...line, 0]));
    return buffer;
  },
  gets: (runtime, [buffer]) => {
    if (!runtime.hasWarnedOfGets) {
      runtime.output('stderr', new TextEncoder().encode('warning: this program uses gets(), which is unsafe.\n'));
      runtime.hasWarnedOfGets = true;
    }
    const line = runtime.standardStreams.stdin.input?.readLine(Number.POSITIVE_INFINITY);
    if (!line?.length) return 0;
    const text = line.at(-1) === 0x0a ? line.subarray(0, -1) : line;
    writeBytes(runtime, asAddress(buffer), Uint8Array.from([...text, 0]));
    return buffer;
  },
  fread: (runtime, [pointer, size, count, stream]) => {
    const input = inputOf(runtime, stream);
    const itemSize = asSize(size);
    if (!input || itemSize === 0) return 0n;
    const bytes = input.readBytes(itemSize * asSize(count));
    writeBytes(runtime, asAddress(pointer), bytes);
    return BigInt(Math.floor(bytes.length / itemSize));
  },
  feof: (runtime, [stream]) => (streamOf(runtime, stream).input?.foundEnd ? 1 : 0),
  ferror: (runtime, [stream]) => (streamOf(runtime, stream).hasError ? 1 : 0),
  clearerr: (runtime, [value]) => {
    clearErrors(streamOf(runtime, value));
    return;
  },
  fopen: (runtime, [pathValue, modeValue]) => {
    const mode = parseFileMode(bytesToText(readCString(runtime, asAddress(modeValue))));
    if (!mode) {
      runtime.errno = ERROR_NUMBERS.EINVAL;
      return 0;
    }
    const openFile = (): number => {
      const path = readPath(runtime, pathValue);
      if (path.startsWith('/dev/')) throw new CRuntimeError('custom', unsupportedMessage(`特別なファイル（${path}）`));
      if (!mode.canWrite && runtime.io.files.kindOf(path) === 'directory')
        throw new CRuntimeError('custom', unsupportedMessage('ディレクトリを fopen で開くこと'));
      return runtime.addStream(new FileStream(runtime.io, path, mode));
    };
    return attempt(runtime, openFile) ?? 0;
  },
  fclose: (runtime, [stream]) => {
    streamOf(runtime, stream).close();
    runtime.streams.set(asAddress(stream), undefined);
    return 0;
  },
  fseek: (runtime, [stream, offset, whence]) => {
    const file = fileOf(runtime, stream, 'fseek');
    const from = (['start', 'current', 'end'] as const)[asNumber(whence)];
    if (from && file.seek(asNumber(offset), from)) return 0;
    runtime.errno = ERROR_NUMBERS.EINVAL;
    return -1;
  },
  ftell: (runtime, [stream]) => {
    const { position } = fileOf(runtime, stream, 'ftell');
    if (position >= 0) return BigInt(position);
    runtime.errno = ERROR_NUMBERS.ESPIPE;
    return -1n;
  },
  rewind: (runtime, [stream]) => {
    const file = fileOf(runtime, stream, 'rewind');
    file.seek(0, 'start');
    clearErrors(file);
    return;
  },
  rename: (runtime, [from, to]) =>
    attempt(runtime, () => {
      runtime.io.files.rename(readPath(runtime, from), readPath(runtime, to));
      return 0;
    }) ?? -1,
};

const EOF = -1;

function requireStandardStream(runtime: Runtime, stream: Value | undefined, name: string): void {
  if (streamOf(runtime, stream) instanceof FileStream)
    throw new CRuntimeError('custom', unsupportedMessage(`ファイルでの ${name}`));
}

function clearErrors(stream: Stream): void {
  stream.hasError = false;
  if (stream.input) stream.input.foundEnd = false;
}

function getLine(runtime: Runtime, line: number, capacity: number, stream: Stream): bigint {
  if (!line || !capacity || !stream.input) {
    runtime.errno = !line || !capacity ? ERROR_NUMBERS.EINVAL : ERROR_NUMBERS.EBADF;
    stream.hasError = true;
    return -1n;
  }
  let address = asAddress(loaderOf(CHAR_POINTER)(runtime, line));
  const size = address === 0 ? 0 : asSize(loaderOf(SIZE_T)(runtime, capacity));
  const bytes = stream.input.readLine(Number.POSITIVE_INFINITY);
  if (size <= bytes.length) {
    // Apple libc rounds the space for the line and its terminating NUL up to a power of two.
    const next = 2 ** Math.ceil(Math.log2(bytes.length + 1));
    address = reallocate(runtime, address, next);
    if (!address) {
      stream.hasError = true;
      return -1n;
    }
    storerOf(CHAR_POINTER)(runtime, line, address);
    storerOf(SIZE_T)(runtime, capacity, BigInt(next));
  }
  const terminated = new Uint8Array(bytes.length + 1);
  terminated.set(bytes);
  writeBytes(runtime, address, terminated);
  return bytes.length > 0 ? BigInt(bytes.length) : -1n;
}

function scanInput(
  runtime: Runtime,
  input: InputStream | undefined,
  [format, ...args]: Value[],
  types: CType[]
): number {
  if (!input) return EOF;
  const scanner = new Scanner(
    runtime,
    input.peek(Number.POSITIVE_INFINITY),
    readCString(runtime, asAddress(format)),
    args,
    types.slice(1)
  );
  const assigned = scanner.scan();
  input.skip(scanner.position);
  if (scanner.foundEnd) input.foundEnd = true;
  return assigned;
}

/** The extra arguments from where a `va_list` points to the last one, as the `v` functions read them. */
function varargsFrom(runtime: Runtime, value: Value | undefined): { values: Value[]; types: CType[] } {
  const address = asAddress(value);
  const block = runtime.memory.find(address) ?? runtime.memory.find(address - 1);
  const slots = block ? runtime.varargTypes.get(block.base) : undefined;
  if (!block || !slots) throw new CRuntimeError('custom', 'va_list が va_start で始めた可変長引数を指していません。');
  const values: Value[] = [];
  const types: CType[] = [];
  for (let slot = (address - block.base) / 8; slot < slots.length;) {
    const type = slots[slot];
    const at = block.base + slot * 8;
    values.push(type.kind === 'record' ? loadRecord(runtime, at, sizeOf(type)) : loaderOf(type)(runtime, at));
    types.push(type);
    slot += Math.ceil(sizeOf(type) / 8);
  }
  return { values, types };
}

/** The `v` functions of stdio.h, which take the extra arguments of a variadic function as a `va_list`. */
export const VARARG_FUNCTIONS: Record<string, NativeFunction> = {
  vprintf: (runtime, [format, list]) => {
    const { values, types } = varargsFrom(runtime, list);
    return STDIO_FUNCTIONS.printf(runtime, [format, ...values], [CHAR_POINTER, ...types], 0);
  },
  vfprintf: (runtime, [stream, format, list]) => {
    const { values, types } = varargsFrom(runtime, list);
    return STDIO_FUNCTIONS.fprintf(runtime, [stream, format, ...values], [CHAR_POINTER, CHAR_POINTER, ...types], 0);
  },
  vsprintf: (runtime, [buffer, format, list]) => {
    const { values, types } = varargsFrom(runtime, list);
    return STDIO_FUNCTIONS.sprintf(runtime, [buffer, format, ...values], [CHAR_POINTER, CHAR_POINTER, ...types], 0);
  },
  vsnprintf: (runtime, [buffer, size, format, list]) => {
    const { values, types } = varargsFrom(runtime, list);
    return STDIO_FUNCTIONS.snprintf(
      runtime,
      [buffer, size, format, ...values],
      [CHAR_POINTER, SIZE_T, CHAR_POINTER, ...types],
      0
    );
  },
  vsscanf: (runtime, [text, format, list]) => {
    const { values, types } = varargsFrom(runtime, list);
    return STDIO_FUNCTIONS.sscanf(runtime, [text, format, ...values], [CHAR_POINTER, CHAR_POINTER, ...types], 0);
  },
  vscanf: (runtime, [format, list]) => {
    const { values, types } = varargsFrom(runtime, list);
    return STDIO_FUNCTIONS.scanf(runtime, [format, ...values], [CHAR_POINTER, ...types], 0);
  },
  vfscanf: (runtime, [stream, format, list]) => {
    const { values, types } = varargsFrom(runtime, list);
    return STDIO_FUNCTIONS.fscanf(runtime, [stream, format, ...values], [CHAR_POINTER, CHAR_POINTER, ...types], 0);
  },
};
