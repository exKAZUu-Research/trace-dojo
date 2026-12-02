import { LIMITS } from '../../interpreter/limits';
import { FileSystemError, type FileSystemErrorCode, type TextReader } from '../../interpreter/programIo';
import type { Span } from '../ast';
import { concatStrings, reserveVec } from '../capacity';
import { normalize } from '../infer';
import type { Program } from '../items';
import { UnsupportedAtRun } from '../runtime';
import { type DerefKind, outputStream, shallow, type Type, typeToString } from '../types';
import { decodeUtf8, utf8Length } from '../utf8';
import {
  BufferedWriter,
  DONE,
  DynValue,
  EnumValue,
  type InputReader,
  type IoErrorPayload,
  IoErrorValue,
  IoStream,
  IterValue,
  type Place,
  sliceBase,
  sliceItems,
  sliceLength,
  type SliceView,
  StringValue,
  StructValue,
  textOf,
  UNIT_VALUE,
  type Value,
} from '../values';
import { define, deref, err, type NativeContext, ok, placeOf, unsupportedAtRun } from './support';

class OpenOptionsValue {
  read = false;
  write = false;
  append = false;
  truncate = false;
  create = false;
  createNew = false;
}

type OsErrorCode = FileSystemErrorCode | 'EBADF';

/** The text, the code, and the kind of each error, as Rust reports them on macOS. */
const OS_ERRORS: Record<OsErrorCode, [string, number, string]> = {
  EBADF: ['Bad file descriptor', 9, 'Uncategorized'],
  ENOENT: ['No such file or directory', 2, 'NotFound'],
  EEXIST: ['File exists', 17, 'AlreadyExists'],
  EISDIR: ['Is a directory', 21, 'IsADirectory'],
  ENOTDIR: ['Not a directory', 20, 'NotADirectory'],
  ENOTEMPTY: ['Directory not empty', 66, 'DirectoryNotEmpty'],
  EINVAL: ['Invalid argument', 22, 'InvalidInput'],
};

export function ioErrorDisplay(value: Value): string {
  const payload = ioErrorPayload(value);
  if (payload.code) {
    const [text, code] = OS_ERRORS[payload.code];
    return `${text} (os error ${code})`;
  }
  return payload.message ?? ioErrorKindDisplay(payload.kind);
}

/** Whether an `io::Error`'s `Display` honours a width: only a custom error's message does, as a `String`'s does. */
export function ioErrorPads(value: Value): boolean {
  const payload = ioErrorPayload(value);
  return !payload.code && payload.message !== undefined;
}

export function ioErrorKindDisplay(kind: string): string {
  return ERROR_KIND_TEXT[kind] ?? kind;
}

const ERROR_KIND_TEXT: Record<string, string> = {
  NotFound: 'entity not found',
  PermissionDenied: 'permission denied',
  ConnectionRefused: 'connection refused',
  ConnectionReset: 'connection reset',
  HostUnreachable: 'host unreachable',
  NetworkUnreachable: 'network unreachable',
  ConnectionAborted: 'connection aborted',
  NotConnected: 'not connected',
  AddrInUse: 'address in use',
  AddrNotAvailable: 'address not available',
  NetworkDown: 'network down',
  BrokenPipe: 'broken pipe',
  AlreadyExists: 'entity already exists',
  WouldBlock: 'operation would block',
  NotADirectory: 'not a directory',
  IsADirectory: 'is a directory',
  DirectoryNotEmpty: 'directory not empty',
  ReadOnlyFilesystem: 'read-only filesystem or storage medium',
  StaleNetworkFileHandle: 'stale network file handle',
  InvalidInput: 'invalid input parameter',
  InvalidData: 'invalid data',
  TimedOut: 'timed out',
  WriteZero: 'write zero',
  StorageFull: 'no storage space',
  NotSeekable: 'seek on unseekable file',
  QuotaExceeded: 'quota exceeded',
  FileTooLarge: 'file too large',
  ResourceBusy: 'resource busy',
  ExecutableFileBusy: 'executable file busy',
  Deadlock: 'deadlock',
  CrossesDevices: 'cross-device link or rename',
  TooManyLinks: 'too many links',
  InvalidFilename: 'invalid filename',
  ArgumentListTooLong: 'argument list too long',
  Interrupted: 'operation interrupted',
  Unsupported: 'unsupported',
  UnexpectedEof: 'unexpected end of file',
  OutOfMemory: 'out of memory',
  Other: 'other error',
  Uncategorized: 'uncategorized error',
};

export function ioErrorDebug(value: Value, indent: number | undefined): string {
  const payload = ioErrorPayload(value);
  const fields: [string, string][] = payload.code
    ? [
        ['code', String(OS_ERRORS[payload.code][1])],
        ['kind', payload.kind],
        ['message', JSON.stringify(OS_ERRORS[payload.code][0])],
      ]
    : [
        ['kind', payload.kind],
        [payload.staticMessage ? 'message' : 'error', JSON.stringify(payload.message ?? '')],
      ];
  // An error made from a kind alone (`io::Error::from(kind)`) shows the kind.
  if (!payload.code && payload.message === undefined) {
    return indent === undefined
      ? `Kind(${payload.kind})`
      : `Kind(\n${'    '.repeat(indent + 1)}${payload.kind},\n${'    '.repeat(indent)})`;
  }
  const name = payload.code ? 'Os' : payload.staticMessage ? 'Error' : 'Custom';
  if (indent === undefined) return `${name} { ${fields.map(([key, text]) => `${key}: ${text}`).join(', ')} }`;
  const pad = '    '.repeat(indent + 1);
  return `${name} {\n${fields.map(([key, text]) => `${pad}${key}: ${text},\n`).join('')}${'    '.repeat(indent)}}`;
}

export function ioErrorPayload(value: Value): IoErrorPayload {
  return (deref(value) as IoErrorValue).payload;
}

function ioError(ctx: NativeContext, payload: IoErrorPayload): Value {
  return new IoErrorValue(ctx.interp.program.adtDef('IoError'), payload);
}

class InvalidInput extends Error {
  constructor(
    message: string,
    readonly staticMessage?: true
  ) {
    super(message);
  }
}

function attempt(ctx: NativeContext, run: () => Value): Value {
  try {
    return ok(ctx, run());
  } catch (error) {
    return readOrFileError(ctx, error);
  }
}

function readOrFileError(ctx: NativeContext, error: unknown): Value {
  if (error instanceof InvalidUtf8) return invalidData(ctx);
  if (error instanceof InvalidInput) {
    return err(ctx, ioError(ctx, { kind: 'InvalidInput', message: error.message, staticMessage: error.staticMessage }));
  }
  if (!(error instanceof FileSystemError)) throw error;
  return err(ctx, ioError(ctx, { code: error.code, kind: OS_ERRORS[error.code][2] }));
}

function pathOf(value: Value): string {
  return textOf(deref(value));
}

function checkedPath(value: Value, ignoreInvalid = false): string {
  const path = pathOf(value);
  if (!path.includes('\0')) return path;
  if (ignoreInvalid) return '';
  throw new InvalidInput('file name contained an unexpected NUL byte', true);
}

function nonemptyPath(path: string): string {
  if (path === '') throw new FileSystemError('ENOENT', path);
  return path;
}

function fileSystemPath(value: Value): string {
  return nonemptyPath(checkedPath(value));
}

function pathKind(
  ctx: NativeContext,
  value: Value,
  errors: 'ignore' | 'propagate' = 'ignore'
): 'directory' | 'file' | undefined {
  const path = checkedPath(value, errors === 'ignore');
  return path === '' ? undefined : ctx.runtime.io.files.kindOf(path, errors);
}

function stream(value: Value): IoStream {
  let held = deref(value);
  while (held instanceof DynValue) held = deref(held.value);
  return held as IoStream;
}

function appendText(ctx: NativeContext, target: Value, text: string): number {
  const place = placeOf(target);
  const current = textOf(place.get());
  ctx.runtime.allocateString(current.length + text.length, text.length);
  place.set(concatStrings(place, text));
  return utf8Length(text);
}

/** The next line of a reader, with its `\n` when it has one, or undefined at the end. */
function readLine(ctx: NativeContext, reader: TextReader): string | undefined {
  if (reader.isAtEnd) return undefined;
  const { text } = reader;
  const end = text.indexOf('\n', reader.position);
  const next = end === -1 ? text.length : end + 1;
  const line = text.slice(reader.position, next);
  reader.position = next;
  ctx.runtime.spend(Math.ceil((line.length + 1) / 64));
  return line;
}

function ownedInput(ctx: NativeContext, text: string): string {
  ctx.runtime.allocateString(text.length);
  return text;
}

function linesOf(ctx: NativeContext, source: Value): IterValue {
  const { reader } = stream(source);
  return new IterValue(() => {
    if (!reader) return err(ctx, badDescriptor(ctx.interp.program));
    let line: string;
    try {
      line = readText(ctx, reader, true);
    } catch (error) {
      return readOrFileError(ctx, error);
    }
    if (line === '') return DONE;
    const content = line.endsWith('\r\n') ? line.slice(0, -2) : line.endsWith('\n') ? line.slice(0, -1) : line;
    return ok(ctx, ownedInput(ctx, content));
  });
}

function reading(ctx: NativeContext, source: Value, read: (reader: InputReader) => Value): Value {
  const { reader } = stream(source);
  return reader ? attempt(ctx, () => read(reader)) : err(ctx, badDescriptor(ctx.interp.program));
}

function badDescriptor(program: Program): Value {
  const payload: IoErrorPayload = { code: 'EBADF', kind: OS_ERRORS.EBADF[2] };
  return new IoErrorValue(program.adtDef('IoError'), payload);
}

/**
 * The bytes of a character that `Read::read` split at the end of a buffer, which the next `read` gives first. The
 * file system holds text, so the reader's position is past that whole character.
 */
const splitBytes = new WeakMap<TextReader, number[]>();

/** `Read::read`: as many of the next bytes as the buffer holds, a character's bytes split across reads as std does. */
function readInto(reader: InputReader, buf: Value): number {
  const target = deref(buf) as Value[] | SliceView;
  const capacity = sliceLength(target);
  const { base, start } = sliceBase(target);
  const bytes = typeof reader === 'function' ? reader(capacity) : textBytes(reader, capacity);
  for (const [index, byte] of bytes.entries()) base[start + index] = BigInt(byte);
  return bytes.length;
}

function textBytes(reader: TextReader, capacity: number): Uint8Array {
  const pending = splitBytes.get(reader) ?? [];
  if (capacity === 0 || (pending.length === 0 && reader.isAtEnd)) return new Uint8Array();
  const text = reader.text.slice(reader.position);
  const bytes = new Uint8Array(Math.min(capacity, pending.length + 3 * text.length));
  const initial = Math.min(pending.length, bytes.length);
  bytes.set(pending.slice(0, initial));
  splitBytes.set(reader, pending.slice(initial));
  const encoder = new TextEncoder();
  const { read, written } = encoder.encodeInto(text, bytes.subarray(initial));
  reader.position += read;
  const length = initial + written;
  if (length < bytes.length && read < text.length) {
    const char = String.fromCodePoint(text.codePointAt(read)!);
    const next = encoder.encode(char);
    const fits = bytes.length - length;
    bytes.set(next.subarray(0, fits), length);
    splitBytes.set(reader, [...next.subarray(fits)]);
    reader.position += char.length;
    return bytes;
  }
  return bytes.subarray(0, length);
}

function readText(ctx: NativeContext, reader: InputReader, line = false): string {
  if (typeof reader === 'function') {
    try {
      // UTF-8 needs at most three bytes per UTF-16 code unit; lines() can also remove a CRLF.
      const maxBytes = 3 * LIMITS.maxStringLength + 2;
      const bytes = collectRead(maxBytes + 1, line ? 10 : undefined, reader);
      if (bytes.length > maxBytes) ctx.runtime.allocateString(LIMITS.maxStringLength + 1, 0, bytes.length);
      return decodeUtf8(bytes, true);
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
      throw new InvalidUtf8();
    }
  }
  if (splitBytes.get(reader)?.length) {
    splitBytes.delete(reader);
    if (line) readLine(ctx, reader);
    else reader.readRest();
    throw new InvalidUtf8();
  }
  return line ? (readLine(ctx, reader) ?? '') : reader.readRest();
}

class InvalidUtf8 extends Error {}

function invalidData(ctx: NativeContext): Value {
  return err(
    ctx,
    ioError(ctx, { kind: 'InvalidData', message: 'stream did not contain valid UTF-8', staticMessage: true })
  );
}

function readLineInto(ctx: NativeContext, reader: InputReader, buf: Value): Value {
  return BigInt(appendText(ctx, buf, readText(ctx, reader, true)));
}

function openInput(ctx: NativeContext, path: string): InputReader {
  const { files } = ctx.runtime.io;
  if (files.resolveStreamPath(path) === 'stdin') return ctx.runtime.io.stdin.reader;
  let read: ReturnType<typeof files.openForReadingBytes>;
  try {
    read = files.openForReadingBytes(path);
  } catch (error) {
    if (!(error instanceof FileSystemError) || error.code !== 'EISDIR') throw error;
    return () => {
      throw error;
    };
  }
  let position = 0;
  return (count, delimiter) => {
    const bytes = read(position, count, delimiter);
    position += bytes.length;
    return bytes;
  };
}

function readRemaining(reader: InputReader): Uint8Array | number[] {
  if (typeof reader === 'function') return reader(Infinity);
  const pending = splitBytes.get(reader) ?? [];
  splitBytes.delete(reader);
  const rest = new TextEncoder().encode(reader.readRest());
  return pending.length > 0 ? [...pending, ...rest] : rest;
}

/** The default capacity of std's buffered reader. */
const READER_CAPACITY = 8192;

function bufferedReader(source: InputReader): Exclude<InputReader, TextReader> {
  const read = typeof source === 'function' ? source : (count: number) => textBytes(source, count);
  let buffer: Uint8Array = new Uint8Array();
  const take = (count: number, delimiter?: number): Uint8Array => {
    if (count === 0) return new Uint8Array();
    if (buffer.length === 0) buffer = read(READER_CAPACITY);
    const part = throughDelimiter(buffer.subarray(0, count), delimiter);
    buffer = buffer.subarray(part.length);
    return part;
  };
  return (count, delimiter) => {
    if (Number.isFinite(count) && delimiter === undefined) {
      return buffer.length === 0 && count >= READER_CAPACITY ? read(count) : take(count);
    }
    return collectRead(count, delimiter, take);
  };
}

function throughDelimiter(bytes: Uint8Array, delimiter?: number): Uint8Array {
  const end = delimiter === undefined ? -1 : bytes.indexOf(delimiter);
  return end < 0 ? bytes : bytes.subarray(0, end + 1);
}

function collectRead(
  count: number,
  delimiter: number | undefined,
  take: (length: number, delimiter?: number) => Uint8Array
): Uint8Array {
  const parts: Uint8Array[] = [];
  let length = 0;
  while (length < count) {
    const part = take(count - length, delimiter);
    if (part.length === 0) break;
    parts.push(part);
    length += part.length;
    if (part.at(-1) === delimiter) break;
  }
  if (parts.length === 1) return parts[0];
  const result = new Uint8Array(length);
  let start = 0;
  for (const part of parts) {
    result.set(part, start);
    start += part.length;
  }
  return result;
}

function openFile(ctx: NativeContext, name: Value, options: OpenOptionsValue): Value {
  return attempt(ctx, () => {
    const checked = checkedPath(name);
    const writes = options.write || options.append;
    const invalid = invalidOptions(options);
    if (invalid) throw new InvalidInput(invalid);
    const path = nonemptyPath(checked);
    if (options.read && options.append) {
      unsupportedAtRun(ctx, '読み込みと書き込みの両方ができるファイル（OpenOptions の read と append）');
    }
    if (!writes) return new IoStream(openInput(ctx, path), undefined, fileInfo(ctx, path));
    const create = options.createNew ? 'exclusive' : options.create ? 'always' : 'never';
    const handle = ctx.runtime.io.files.open(path, { create, truncate: options.truncate, append: options.append });
    const reader: InputReader | undefined = options.read
      ? (count, delimiter) => handle.readBytes(count, undefined, delimiter)
      : undefined;
    return new IoStream(reader, handle, fileInfo(ctx, path));
  });
}

/** What a `File`'s `Debug` shows: its descriptor, numbered from 3 in the order files open, and its path. */
function fileInfo(ctx: NativeContext, path: string): { fd: number; path: string } {
  return { fd: ctx.runtime.nextFileDescriptor++, path };
}

function joinPath(base: string, part: string): string {
  if (part.startsWith('/') || base === '') return part;
  return base.endsWith('/') ? `${base}${part}` : `${base}/${part}`;
}

function options(value: Value): OpenOptionsValue {
  return deref(value) as unknown as OpenOptionsValue;
}

define({
  'std::io::stdin': (_args, ctx) => new IoStream(ctx.runtime.io.stdin.reader, undefined),
  'Stdin::lock': ([self]) => stream(self),
  'Stdin::read_line': ([self, buf], ctx) => reading(ctx, self, (reader) => readLineInto(ctx, reader, buf)),
  'Stdin::lines': ([self], ctx) => linesOf(ctx, self),
  'std::io::Read::read': ([self, buf], ctx) => reading(ctx, self, (reader) => BigInt(readInto(reader, buf))),
  'std::io::Read::read_to_string': ([self, buf], ctx) =>
    reading(ctx, self, (reader) => BigInt(appendText(ctx, buf, readText(ctx, reader)))),
  'std::io::Read::read_to_end': ([self, buf], ctx) =>
    reading(ctx, self, (reader) => {
      const bytes = readRemaining(reader);
      const items = placeOf(buf).get() as Value[];
      ctx.runtime.allocate(bytes.length);
      reserveVec(items, items.length, bytes.length, 1);
      for (const byte of bytes) items.push(BigInt(byte));
      return BigInt(bytes.length);
    }),
  'std::io::BufRead::read_line': ([self, buf], ctx) => reading(ctx, self, (reader) => readLineInto(ctx, reader, buf)),
  'std::io::BufRead::lines': ([self], ctx) => linesOf(ctx, self),
  'std::io::read_to_string': ([reader], ctx) =>
    reading(ctx, reader, (source) => ownedInput(ctx, readText(ctx, source))),
  'BufReader<_>::new': ([inner]) => {
    const { reader } = stream(inner);
    return new IoStream(reader && bufferedReader(reader), undefined);
  },
  'BufWriter<_>::new': ([inner], ctx) => {
    // Its drop passes on what it holds.
    ctx.interp.dropper.activate();
    const { runtime, span } = ctx;
    const { type } = concreteWriter(ctx.typeArgs[0], inner);
    const stream = outputStream(writtenType(type));
    if (!stream && writeTarget(type) !== 'file') {
      unsupportedAtRun(ctx, `BufWriter<${typeToString(writtenType(type))}> を作ること`);
    }
    return new BufferedWriter((bytes) => {
      if (!stream) return writeToStream(ctx.interp.program, inner, bytes, span);
      runtime.writeBytes(stream, bytes);
      return;
    });
  },
  'Error::new': ([kind, error], ctx) =>
    ioError(ctx, {
      kind: ctx.interp.program.adtDef('IoErrorKind').variants[(deref(kind) as EnumValue).variant].name,
      ...customError(ctx, error),
    }),
  'Error::from': ([kind], ctx) =>
    ioError(ctx, { kind: ctx.interp.program.adtDef('IoErrorKind').variants[(deref(kind) as EnumValue).variant].name }),
  'Error::other': ([error], ctx) => ioError(ctx, { kind: 'Other', ...customError(ctx, error) }),
  'Error::kind': ([self], ctx) => {
    const def = ctx.interp.program.adtDef('IoErrorKind');
    const name = ioErrorPayload(self).kind;
    return new EnumValue(
      def,
      def.variants.findIndex((variant) => variant.name === name),
      []
    );
  },
  'File::open': ([path], ctx) => openFile(ctx, path, Object.assign(new OpenOptionsValue(), { read: true })),
  'File::create': ([path], ctx) =>
    openFile(ctx, path, Object.assign(new OpenOptionsValue(), { write: true, create: true, truncate: true })),
  'File::create_new': ([path], ctx) =>
    openFile(ctx, path, Object.assign(new OpenOptionsValue(), { read: true, write: true, createNew: true })),
  'File::options': () => new OpenOptionsValue() as unknown as Value,
  'OpenOptions::new': () => new OpenOptionsValue() as unknown as Value,
  'OpenOptions::read': ([self, flag]) => setOption(self, 'read', flag),
  'OpenOptions::write': ([self, flag]) => setOption(self, 'write', flag),
  'OpenOptions::append': ([self, flag]) => setOption(self, 'append', flag),
  'OpenOptions::truncate': ([self, flag]) => setOption(self, 'truncate', flag),
  'OpenOptions::create': ([self, flag]) => setOption(self, 'create', flag),
  'OpenOptions::create_new': ([self, flag]) => setOption(self, 'createNew', flag),
  'OpenOptions::open': ([self, path], ctx) => openFile(ctx, path, options(self)),
  'std::fs::read_to_string': ([path], ctx) =>
    attempt(ctx, () => ownedInput(ctx, readText(ctx, openInput(ctx, fileSystemPath(path))))),
  'std::fs::read': ([path], ctx) =>
    attempt(ctx, () => {
      const bytes = readRemaining(openInput(ctx, fileSystemPath(path)));
      ctx.runtime.allocate(bytes.length);
      return Array.from(bytes, BigInt);
    }),
  'std::fs::write': ([path, contents], ctx) =>
    attempt(ctx, () => {
      const file = ctx.runtime.io.files.open(fileSystemPath(path), { create: 'always', truncate: true, append: false });
      const target = deref(contents);
      if (typeof target === 'string' || target instanceof StringValue) {
        file.write(textOf(target));
      } else {
        const bytes = Uint8Array.from(sliceItems(target as Value[] | SliceView), (byte) => Number(byte as bigint));
        file.writeRawBytes(bytes, () => rejectNonUtf8Write(ctx.span));
      }
      return UNIT_VALUE;
    }),
  'std::fs::remove_file': ([path], ctx) =>
    attempt(ctx, () => {
      ctx.runtime.io.files.remove(fileSystemPath(path), 'file');
      return UNIT_VALUE;
    }),
  'std::fs::create_dir': ([path], ctx) =>
    attempt(ctx, () => {
      ctx.runtime.io.files.createDirectory(fileSystemPath(path), false);
      return UNIT_VALUE;
    }),
  'std::fs::create_dir_all': ([path], ctx) =>
    attempt(ctx, () => {
      const directory = checkedPath(path);
      if (directory) ctx.runtime.io.files.createDirectory(directory, true);
      return UNIT_VALUE;
    }),
  'std::fs::remove_dir': ([path], ctx) =>
    attempt(ctx, () => {
      ctx.runtime.io.files.remove(fileSystemPath(path), 'directory');
      return UNIT_VALUE;
    }),
  'std::fs::rename': ([from, to], ctx) =>
    attempt(ctx, () => {
      const source = checkedPath(from);
      const destination = checkedPath(to);
      ctx.runtime.io.files.rename(nonemptyPath(source), nonemptyPath(destination));
      return UNIT_VALUE;
    }),
  'std::fs::copy': ([from, to], ctx) => {
    const { files } = ctx.runtime.io;
    const { span } = ctx;
    if (pathKind(ctx, from) === 'directory') {
      return err(
        ctx,
        ioError(ctx, {
          kind: 'InvalidInput',
          message: 'the source path is neither a regular file nor a symlink to a regular file',
          staticMessage: true,
        })
      );
    }
    return attempt(ctx, () => {
      const readSource = files.openForReadingBytes(fileSystemPath(from));
      const destination = files.open(fileSystemPath(to), { create: 'always', truncate: true, append: false });
      const bytes = readSource(0, Number.POSITIVE_INFINITY);
      destination.writeRawBytes(bytes, () => rejectNonUtf8Write(span));
      return BigInt(bytes.length);
    });
  },
  'std::fs::exists': ([path], ctx) => attempt(ctx, () => pathKind(ctx, path, 'propagate') !== undefined),
  // The length of a file's bytes; a directory's, which depends on the platform, is given as 0.
  'std::fs::metadata': ([path], ctx) =>
    attempt(ctx, () => {
      const name = fileSystemPath(path);
      const stat = ctx.runtime.io.files.stat(name, 'propagate');
      if (!stat) throw new FileSystemError('ENOENT', name);
      return new StructValue(ctx.interp.program.adtDef('Metadata'), [BigInt(stat.byteLength), stat.kind === 'file']);
    }),
  'Metadata::len': ([self]) => (deref(self) as StructValue).fields[0],
  'Metadata::is_file': ([self]) => (deref(self) as StructValue).fields[1],
  'Metadata::is_dir': ([self]) => !(deref(self) as StructValue).fields[1],
  'Path::new': ([s]) => pathOf(s),
  'Path::exists': ([self], ctx) => pathKind(ctx, self) !== undefined,
  'Path::is_file': ([self], ctx) => pathKind(ctx, self) === 'file',
  'Path::is_dir': ([self], ctx) => pathKind(ctx, self) === 'directory',
  'Path::to_str': ([self], ctx) => some(ctx, pathOf(self)),
  'Path::display': ([self]) => pathOf(self),
  'Path::join': ([self, part]) => joinPath(pathOf(self), pathOf(part)),
  'Path::to_path_buf': ([self]) => pathOf(self),
  'PathBuf::new': () => '',
  'PathBuf::from': ([s]) => pathOf(s),
  'PathBuf::push': ([self, part]) => {
    const place = placeOf(self);
    place.set(joinPath(pathOf(place.get()), pathOf(part)));
    return UNIT_VALUE;
  },
  'PathBuf::as_path': ([self]) => pathOf(self),
});

function setOption(self: Value, key: keyof OpenOptionsValue, flag: Value): Value {
  const place = self as Place;
  (options(place) as unknown as Record<string, boolean>)[key] = flag as boolean;
  return place;
}

function some(ctx: NativeContext, value: Value): Value {
  return new EnumValue(ctx.interp.program.adtDef('Option'), 1, [value]);
}

/** std's message for options it rejects with `InvalidInput`, before it asks the system. */
function invalidOptions(options: OpenOptionsValue): string | undefined {
  // std checks creating and truncating first.
  const writes = options.write || options.append;
  if (!writes && (options.create || options.truncate || options.createNew)) {
    return 'creating or truncating a file requires write or append access';
  }
  // Appending keeps what the file holds, so it truncates only a file it creates anew.
  if (options.append && options.truncate && !options.createNew) {
    return 'creating or truncating a file requires write or append access';
  }
  return !options.read && !writes ? 'must specify at least one of read, write, or append access' : undefined;
}

const fileEncoder = new TextEncoder();

export function writeToStream(
  program: Program,
  target: Value,
  data: string | Uint8Array,
  span: Span
): Value | undefined {
  const { writer } = stream(target);
  if (!writer) return badDescriptor(program);
  const bytes = typeof data === 'string' ? fileEncoder.encode(data) : data;
  writer.writeRawBytes(bytes, () => rejectNonUtf8Write(span));
  return undefined;
}

function rejectNonUtf8Write(span: Span): never {
  throw new UnsupportedAtRun('UTF-8 でないバイト列をファイルに書くことは、この採点環境では使えません。', span);
}

const WRITER_OWNERS = new Set(['Box', 'MutexGuard', 'RwLockWriteGuard', 'RefMut']);

/** The writer a `Write` method writes into: the one a `dyn Write` holds when it runs (`&mut dyn Write` as `W`). */
export function concreteWriter(type: Type, value: Value): { type: Type; value: Value } {
  let writer = { type, value };
  for (;;) {
    const held = writtenType(writer.type).kind === 'dyn' ? deref(writer.value) : undefined;
    if (!(held instanceof DynValue)) return writer;
    writer = { type: held.type, value: held.value };
  }
}

/** What `write!` writes into: it reaches a writer through what derefs mutably to it (a lock's guard, a `Box`). */
export function writtenType(type: Parameters<typeof normalize>[0], derefs?: DerefKind[]): ReturnType<typeof normalize> {
  let t = normalize(shallow(type));
  while (t.kind === 'ref' || (t.kind === 'adt' && WRITER_OWNERS.has(t.def.builtin ?? ''))) {
    derefs?.push(t.kind === 'ref' ? (t.mutable ? 'mutRef' : 'ref') : t.def.builtin === 'Box' ? 'own' : 'user');
    t = normalize(shallow(t.kind === 'ref' ? t.target : t.args[0]));
  }
  return t;
}

/** `io::Write` for `Vec<u8>`: the bytes go on its end, growing it as `extend_from_slice` does. */
export function appendByteValues(target: Value, bytes: readonly Value[]): void {
  const items = deref(target) as Value[];
  reserveVec(items, items.length, bytes.length, 1);
  for (const byte of bytes) items.push(byte);
}

function isU8(type: Parameters<typeof normalize>[0]): boolean {
  const t = normalize(shallow(type));
  return t.kind === 'int' && t.name === 'u8';
}

export function writeTarget(type: Parameters<typeof normalize>[0]): 'file' | 'buffered' | 'bytes' | undefined {
  const t = writtenType(type);
  if (t.kind !== 'adt') return undefined;
  if (t.def.builtin === 'File') return 'file';
  if (t.def.builtin === 'Vec' && isU8(t.args[0])) return 'bytes';
  if (t.def.builtin !== 'BufWriter' || t.args.length === 0) return undefined;
  // `BufWriter::new` checks the writer a `dyn Write` or a type parameter stands for when it is made.
  const inner = writtenType(t.args[0]);
  return inner.kind === 'dyn' || inner.kind === 'param' || writeTarget(inner) === 'file' || outputStream(inner)
    ? 'buffered'
    : undefined;
}

/** The error an `io::Error` wraps, whose `Display` and `Debug` it shows when it is printed, not when it is made. */
function customError(ctx: NativeContext, error: Value): Pick<IoErrorPayload, 'wrapped'> {
  return { wrapped: { value: error, type: ctx.typeArgs[0] } };
}
