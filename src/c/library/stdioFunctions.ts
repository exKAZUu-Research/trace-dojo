import type { Value } from '../arith';
import { CRuntimeError } from '../errors';
import { loaderOf, loadRecord, type NativeFunction, type Runtime } from '../runtime';
import { CHAR_POINTER, type CType, SIZE_T, sizeOf } from '../types';
import { unsupportedMessage } from '../unsupported';
import type { InputStream } from './inputStream';
import { formatPrintf } from './printf';
import { Scanner } from './scanner';
import { errorMessage } from './stringFunctions';
import { asAddress, asNumber, asSize, readBytes, readCString, writeBytes } from './support';

/** The stream a `FILE *` argument names: a standard stream, the only ones a program may use. */
function streamOf(runtime: Runtime, value: Value | undefined): 'stdin' | 'stdout' | 'stderr' {
  const address = asAddress(value);
  if (address === runtime.streams.stdin) return 'stdin';
  if (address === runtime.streams.stdout) return 'stdout';
  if (address === runtime.streams.stderr) return 'stderr';
  if (address === 0) throw new CRuntimeError('nullArgument');
  throw new CRuntimeError('custom', unsupportedMessage('ファイルの読み書き'));
}

function outputOf(runtime: Runtime, value: Value | undefined): 'stdout' | 'stderr' {
  const stream = streamOf(runtime, value);
  if (stream === 'stdin') throw new CRuntimeError('custom', unsupportedMessage('標準入力への書き込み'));
  return stream;
}

function inputOf(runtime: Runtime, value: Value | undefined): InputStream {
  if (streamOf(runtime, value) !== 'stdin')
    throw new CRuntimeError('custom', unsupportedMessage('標準出力・標準エラー出力からの読み込み'));
  return runtime.input;
}

function write(runtime: Runtime, stream: 'stdout' | 'stderr', bytes: Uint8Array | number[]): void {
  runtime.output(stream, bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes));
}

function printTo(stream: 'stdout' | 'stderr' | 'argument'): NativeFunction {
  return (runtime, args, types) => {
    const offset = stream === 'argument' ? 1 : 0;
    const target = stream === 'argument' ? outputOf(runtime, args[0]) : stream;
    const format = readCString(runtime, asAddress(args[offset]));
    const bytes = formatPrintf(runtime, format, args.slice(offset + 1), types.slice(offset + 1));
    write(runtime, target, bytes);
    return bytes.length;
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
    write(runtime, 'stdout', [...readCString(runtime, asAddress(s)), 0x0a]);
    return 10;
  },
  putchar: (runtime, [c]) => {
    const byte = asNumber(c) & 0xff;
    write(runtime, 'stdout', [byte]);
    return byte;
  },
  fputs: (runtime, [s, stream]) => {
    const bytes = readCString(runtime, asAddress(s));
    write(runtime, outputOf(runtime, stream), bytes);
    return bytes.length;
  },
  fputc: (runtime, [c, stream]) => {
    const byte = asNumber(c) & 0xff;
    write(runtime, outputOf(runtime, stream), [byte]);
    return byte;
  },
  putc: (runtime, [c, stream]) => {
    const byte = asNumber(c) & 0xff;
    write(runtime, outputOf(runtime, stream), [byte]);
    return byte;
  },
  fwrite: (runtime, [pointer, size, count, stream]) => {
    const target = outputOf(runtime, stream);
    const total = asSize(size) * asSize(count);
    write(runtime, target, readBytes(runtime, asAddress(pointer), total));
    return BigInt(asSize(size) === 0 ? 0 : asSize(count));
  },
  fflush: (runtime, [stream]) => {
    if (asAddress(stream) !== 0) streamOf(runtime, stream);
    return 0;
  },
  setbuf: (runtime, [stream]) => {
    streamOf(runtime, stream);
    return;
  },
  setvbuf: (runtime, [stream]) => {
    streamOf(runtime, stream);
    return 0;
  },
  perror: (runtime, [s]) => {
    const address = asAddress(s);
    const prefix = address === 0 ? [] : [...readCString(runtime, address)];
    const message = new TextEncoder().encode(errorMessage(runtime.errno));
    const head = prefix.length > 0 ? [...prefix, 0x3a, 0x20] : [];
    write(runtime, 'stderr', [...head, ...message, 0x0a]);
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
  scanf: (runtime, args, types) => scanInput(runtime, runtime.input, args, types),
  fscanf: (runtime, args, types) => scanInput(runtime, inputOf(runtime, args[0]), args.slice(1), types.slice(1)),
  getchar: (runtime) => runtime.input.read() ?? EOF,
  getc: (runtime, [stream]) => inputOf(runtime, stream).read() ?? EOF,
  fgetc: (runtime, [stream]) => inputOf(runtime, stream).read() ?? EOF,
  ungetc: (runtime, [c, stream]) => {
    const input = inputOf(runtime, stream);
    if (asNumber(c) === EOF) return EOF;
    const byte = asNumber(c) & 0xff;
    input.unread(byte);
    return byte;
  },
  fgets: (runtime, [buffer, size, stream]) => {
    const count = asNumber(size);
    const input = inputOf(runtime, stream);
    if (count <= 0) return 0;
    const line = input.readLine(count - 1);
    if (line.length === 0 && count > 1) return 0;
    writeBytes(runtime, asAddress(buffer), Uint8Array.from([...line, 0]));
    return buffer;
  },
  gets: (runtime, [buffer]) => {
    if (!runtime.hasWarnedOfGets) {
      write(runtime, 'stderr', new TextEncoder().encode('warning: this program uses gets(), which is unsafe.\n'));
      runtime.hasWarnedOfGets = true;
    }
    const line = runtime.input.readLine(Number.POSITIVE_INFINITY);
    if (line.length === 0) return 0;
    const text = line.at(-1) === 0x0a ? line.subarray(0, -1) : line;
    writeBytes(runtime, asAddress(buffer), Uint8Array.from([...text, 0]));
    return buffer;
  },
  fread: (runtime, [pointer, size, count, stream]) => {
    const input = inputOf(runtime, stream);
    const itemSize = asSize(size);
    if (itemSize === 0) return 0n;
    const bytes = input.readBytes(itemSize * asSize(count));
    writeBytes(runtime, asAddress(pointer), bytes);
    return BigInt(Math.floor(bytes.length / itemSize));
  },
  feof: (runtime, [stream]) => (streamOf(runtime, stream) === 'stdin' && runtime.input.foundEnd ? 1 : 0),
  ferror: (runtime, [stream]) => {
    streamOf(runtime, stream);
    return 0;
  },
  clearerr: (runtime, [stream]) => {
    if (streamOf(runtime, stream) === 'stdin') runtime.input.foundEnd = false;
    return;
  },
};

const EOF = -1;

function scanInput(runtime: Runtime, input: InputStream, [format, ...args]: Value[], types: CType[]): number {
  const scanner = new Scanner(
    runtime,
    input.unreadBytes,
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
