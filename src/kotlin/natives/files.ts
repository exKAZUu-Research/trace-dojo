import {
  encodeJvmText,
  type FileHandle,
  FileSystemError,
  type ProgramIO,
  ReadAheadBuffer,
  type StandardInput,
  type TextReader,
  UTF8_ENCODER,
} from '../../interpreter/programIo';
import { javaFileKind, javaFileLength, normalizeSlashes, parentPathOf } from '../../java/builtinIoSupport';
import { stringHash, stringOf } from '../format';
import { type Frame, KotlinThrow, ProgramExit } from '../runtime';
import { KObject, NULL, type Value } from '../values';
import { BufferedFileWriter } from './fileWriters';
import { defineNative, defineNativeProperty, libraryClass, newObjectArray, throwError } from './registry';

const INPUT_BUFFER_SIZE = 8192;
const CONSOLE_DECODE_BUFFER_SIZE = 32;
const consoleReaders = new WeakMap<StandardInput, ConsoleReader>();

// The host's clocks, as the Java interpreter's System gives them.
defineNative('java.lang.System.currentTimeMillis()', () => BigInt(Date.now()));
defineNative('java.lang.System.nanoTime()', () => BigInt(Math.round(performance.now() * 1_000_000)));

defineNative('kotlin.system.exitProcess(Int)', (_frame, _receiver, [status]) => {
  throw new ProgramExit(status as number);
});

/** The standard input that `readln` and `readLine` read, a line at a time. */
defineNative('kotlin.io.readLine()', (frame) => readConsoleLine(frame) ?? NULL);
defineNative('kotlin.io.readlnOrNull()', (frame) => readConsoleLine(frame) ?? NULL);
defineNative('kotlin.io.readln()', (frame) => {
  const line = readConsoleLine(frame);
  return line ?? throwError(frame, 'kotlin.io.ReadAfterEOFException', 'EOF has already been reached');
});

function readConsoleLine(frame: Frame): string | undefined {
  const { stdin } = frame.runtime.io;
  let reader = consoleReaders.get(stdin);
  if (!reader) {
    reader = new ConsoleReader(stdin);
    consoleReaders.set(stdin, reader);
  }
  return reader.readLine(frame);
}

class ConsoleReader {
  private bytes: Uint8Array = new Uint8Array(0);
  private offset = 0;
  private readonly batch = new Uint8Array(CONSOLE_DECODE_BUFFER_SIZE);
  private readonly decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

  constructor(private readonly stdin: StandardInput) {}

  readLine(frame: Frame): string | undefined {
    let text = '';
    let pendingBytes = 0;
    for (;;) {
      const length = this.fillBatch(pendingBytes);
      const bytes = this.batch.subarray(0, length);
      if (length === pendingBytes) return text + this.decode(frame, bytes) || undefined;
      if (bytes[length - 1] === 10) {
        text += this.decode(frame, bytes.subarray(0, -1));
        return text.endsWith('\r') ? text.slice(0, -1) : text;
      }
      const end = utf8CompleteEnd(bytes);
      text += this.decode(frame, bytes.subarray(0, end));
      pendingBytes = length - end;
      this.batch.copyWithin(0, end, length);
    }
  }

  // Kotlin/JVM checks a line's UTF-8 in 32-byte batches and leaves later bytes unread after an error.
  private fillBatch(start: number): number {
    let length = start;
    while (length < this.batch.length && (this.offset < this.bytes.length || this.refill())) {
      const available = this.bytes.subarray(this.offset, this.offset + this.batch.length - length);
      const newline = available.indexOf(10);
      const part = newline === -1 ? available : available.subarray(0, newline + 1);
      this.batch.set(part, length);
      this.offset += part.length;
      length += part.length;
      if (newline !== -1) break;
    }
    return length;
  }

  private refill(): boolean {
    this.bytes = this.stdin.readBytes(INPUT_BUFFER_SIZE);
    this.offset = 0;
    return this.bytes.length > 0;
  }

  private decode(frame: Frame, bytes: Uint8Array): string {
    try {
      return this.decoder.decode(bytes);
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
      const [constructor] = libraryClass('java.nio.charset.MalformedInputException').constructors;
      const exception = constructor?.invoke?.(frame, undefined, [malformedUtf8Length(bytes)], undefined);
      if (!(exception instanceof KObject)) throw new TypeError('MalformedInputException could not be constructed');
      throw new KotlinThrow(exception);
    }
  }
}

function malformedUtf8Length(bytes: Uint8Array): number {
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  let start = 0;
  for (let offset = 0; offset < bytes.length; offset++) {
    try {
      if (decoder.decode(bytes.subarray(offset, offset + 1), { stream: true }) !== '') start = offset + 1;
    } catch {
      // OpenJDK reports an encoded surrogate as one malformed sequence, including its valid continuation bytes.
      if (bytes[start] === 0xed && bytes[offset] >= 0xa0 && bytes[offset] <= 0xbf)
        return (bytes[offset + 1] & 0xc0) === 0x80 ? 3 : 2;
      return Math.max(1, offset - start);
    }
  }
  return bytes.length - start;
}

function openInputTextReader(io: ProgramIO): TextReader {
  const decoder = new TextDecoder('utf-8', { ignoreBOM: true });
  const buffer = new ReadAheadBuffer(io, () => {
    const bytes = io.stdin.readBytes(INPUT_BUFFER_SIZE);
    return buffer.append(decoder.decode(bytes, { stream: bytes.length > 0 }));
  });
  return buffer.reader;
}

function pathOf(file: Value): string {
  return (file as KObject).native?.path as string;
}

function pathForOpen(path: string): string {
  if (path === '') throw new FileSystemError('ENOENT', path);
  return path;
}

function newFile(path: string): KObject {
  const file = new KObject(libraryClass('java.io.File'), 0);
  file.native = { path };
  return file;
}

/**
 * A File's path from its parent's and its own, normalized as java.io.File normalizes them, as the Java interpreter
 * does: an empty parent is the root.
 */
function joined(parent: string | undefined, child: string): string {
  if (parent === undefined) return normalizeSlashes(child);
  if (parent === '') return normalizeSlashes(`/${child}`);
  return normalizeSlashes(`${parent}/${child}`);
}

function nameOf(path: string): string {
  const index = path.lastIndexOf('/');
  return index === -1 ? path : path.slice(index + 1);
}

/** Rethrows a file system's error as the exception Java's file streams throw, as `a.txt (No such file or directory)`. */
function rethrown(frame: Frame, path: string, error: unknown): never {
  if (!(error instanceof FileSystemError)) throw error;
  const reason =
    error.code === 'EISDIR'
      ? 'Is a directory'
      : error.code === 'ENOTDIR'
        ? 'Not a directory'
        : 'No such file or directory';
  return throwError(frame, 'java.io.FileNotFoundException', `${path} (${reason})`);
}

function writeFile(frame: Frame, path: string, text: string, append: boolean): void {
  try {
    // A lone surrogate encodes as `?` in UTF-8 on the JVM, as the Java interpreter's file sink writes it.
    const file = frame.runtime.io.files.open(pathForOpen(path), { create: 'always', truncate: !append, append });
    file.writeBytes(UTF8_ENCODER.encode(encodeJvmText(text)));
  } catch (error) {
    rethrown(frame, path, error);
  }
}

function attempt(run: () => void): boolean {
  try {
    run();
    return true;
  } catch (error) {
    if (error instanceof FileSystemError) return false;
    throw error;
  }
}

defineNative('java.io.File.<init>(String)', (_frame, receiver, [path]) => {
  (receiver as KObject).native = { path: normalizeSlashes(path as string) };
});
defineNative('java.io.File.<init>(String?, String)', (_frame, receiver, [parent, child]) => {
  (receiver as KObject).native = { path: joined(parent === NULL ? undefined : (parent as string), child as string) };
});
defineNative('java.io.File.<init>(File?, String)', (_frame, receiver, [parent, child]) => {
  (receiver as KObject).native = { path: joined(parent === NULL ? undefined : pathOf(parent), child as string) };
});
defineNativeProperty('java.io.File.name', (_frame, receiver) => nameOf(pathOf(receiver)));
defineNativeProperty('java.io.File.path', (_frame, receiver) => pathOf(receiver));
defineNativeProperty('java.io.File.absolutePath', (_frame, receiver) => {
  const path = pathOf(receiver);
  return path.startsWith('/') ? path : joined('', path);
});
defineNativeProperty('java.io.File.parent', (_frame, receiver) => parentPathOf(pathOf(receiver)) ?? NULL);
defineNativeProperty('java.io.File.parentFile', (_frame, receiver) => {
  const parent = parentPathOf(pathOf(receiver));
  return parent === undefined ? NULL : newFile(parent);
});
defineNativeProperty(
  'java.io.File.isFile',
  (frame, receiver) => javaFileKind(frame.runtime.io.files, pathOf(receiver)) === 'file'
);
defineNativeProperty(
  'java.io.File.isDirectory',
  (frame, receiver) => javaFileKind(frame.runtime.io.files, pathOf(receiver)) === 'directory'
);
defineNative(
  'java.io.File.exists()',
  (frame, receiver) => javaFileKind(frame.runtime.io.files, pathOf(receiver)) !== undefined
);
defineNative('java.io.File.length()', (frame, receiver) => javaFileLength(frame.runtime.io.files, pathOf(receiver)));
defineNative('java.io.File.delete()', (frame, receiver) =>
  attempt(() => frame.runtime.io.files.remove(pathOf(receiver)))
);
defineNative('java.io.File.mkdir()', (frame, receiver) =>
  attempt(() => frame.runtime.io.files.createDirectory(pathOf(receiver), false))
);
defineNative('java.io.File.mkdirs()', (frame, receiver) => {
  const { files } = frame.runtime.io;
  if (files.kindOf(pathOf(receiver)) !== undefined) return false;
  return attempt(() => files.createDirectory(pathOf(receiver), true));
});
defineNative('java.io.File.createNewFile()', (frame, receiver) => {
  const path = pathOf(receiver);
  try {
    frame.runtime.io.files.open(pathForOpen(path), { create: 'exclusive', truncate: false, append: true });
    return true;
  } catch (error) {
    if (!(error instanceof FileSystemError)) throw error;
    if (error.code === 'EEXIST' || error.code === 'EISDIR') return false;
    return throwError(
      frame,
      'java.io.IOException',
      error.code === 'ENOTDIR' ? 'Not a directory' : 'No such file or directory'
    );
  }
});
defineNative('java.io.File.renameTo(File)', (frame, receiver, [dest]) =>
  attempt(() => frame.runtime.io.files.rename(pathOf(receiver), pathOf(dest)))
);
defineNative('java.io.File.list()', (frame, receiver) => {
  const path = pathOf(receiver);
  if (javaFileKind(frame.runtime.io.files, path) !== 'directory') return NULL;
  return newObjectArray(frame, frame.runtime.io.files.list(path), libraryClass('kotlin.String'));
});
defineNative('java.io.File.listFiles()', (frame, receiver) => {
  const path = pathOf(receiver);
  if (javaFileKind(frame.runtime.io.files, path) !== 'directory') return NULL;
  return newObjectArray(
    frame,
    frame.runtime.io.files.list(path).map((name) => newFile(joined(path, name))),
    libraryClass('java.io.File')
  );
});
defineNative(
  'java.io.File.equals(Any?)',
  (_frame, receiver, [other]) =>
    other instanceof KObject && other.cls === (receiver as KObject).cls && pathOf(other) === pathOf(receiver)
);
// Java's File.hashCode is the path's hash code xored with 1234321 on Unix.
defineNative('java.io.File.hashCode()', (frame, receiver) => stringHash(pathOf(receiver), frame) ^ 1_234_321);
defineNative('java.io.File.toString()', (_frame, receiver) => pathOf(receiver));

defineNative('kotlin.io.File.readText()', (frame, receiver) => {
  const path = pathOf(receiver);
  const { io } = frame.runtime;
  try {
    const reader =
      io.files.resolveStreamPath(path) === 'stdin' ? openInputTextReader(io) : io.openReader(pathForOpen(path));
    return reader.readRest();
  } catch (error) {
    return rethrown(frame, path, error);
  }
});
defineNative('kotlin.io.File.writeText(String)', (frame, receiver, [text]) => {
  writeFile(frame, pathOf(receiver), text as string, false);
});
defineNative('kotlin.io.File.appendText(String)', (frame, receiver, [text]) => {
  writeFile(frame, pathOf(receiver), text as string, true);
});
defineNative('kotlin.io.File.bufferedReader(java.nio.charset.Charset, Int)', (frame, receiver, [, size]) => {
  const path = pathOf(receiver);
  const { io } = frame.runtime;
  let reader: BufferedReaderInput;
  try {
    const input =
      io.files.resolveStreamPath(path) === 'stdin'
        ? io.stdin
        : io.files.open(pathForOpen(path), { create: 'never', truncate: false, append: false }, true);
    reader = new BufferedReaderInput(input, bufferSize(frame, size as number));
  } catch (error) {
    return rethrown(frame, path, error);
  }
  let activeFrame: Frame | undefined;
  const buffer = new ReadAheadBuffer(io, () => {
    const caller = activeFrame;
    if (!caller) throw new Error('Buffered text was read outside a Kotlin reader operation');
    return buffer.append(reader.readChunk(), (length, added) => caller.runtime.allocateString(caller, length, added));
  });
  const read = <T>(caller: Frame, operation: (text: TextReader) => T): T => {
    activeFrame = caller;
    try {
      return operation(buffer.reader);
    } finally {
      activeFrame = undefined;
    }
  };
  const source: BufferedReaderSource = {
    isReady: (caller) => read(caller, (text) => text.readyAfterLine(() => reader.isReady)),
    read,
  };
  const value = new KObject(libraryClass('java.io.BufferedReader'), 0);
  value.native = { source };
  return value;
});

class BufferedReaderInput {
  private readonly decoder = new TextDecoder('utf-8', { ignoreBOM: true });
  private pending = '';
  private partial = new Uint8Array(0);

  constructor(
    private readonly source: FileHandle | StandardInput,
    private readonly capacity: number
  ) {}

  get isReady(): boolean {
    return this.pending !== '' || this.partial.length > 0 || this.source.hasUnreadBytes;
  }

  readChunk(): string {
    let text = this.pending;
    while (text.length < this.capacity) {
      // OpenJDK's StreamDecoder keeps partial UTF-8 bytes in the buffer it refills.
      const bytes = this.source.readBytes(INPUT_BUFFER_SIZE - this.partial.length);
      if (bytes.length === 0) {
        text += this.decoder.decode(this.partial);
        this.partial = new Uint8Array(0);
        break;
      }
      text += this.decodeCompleteBytes(bytes);
    }
    let end = Math.min(this.capacity, text.length);
    if (end > 1 && end < text.length && /[\uD800-\uDBFF]/u.test(text[end - 1])) end--;
    this.pending = text.slice(end);
    return text.slice(0, end);
  }

  private decodeCompleteBytes(bytes: Uint8Array): string {
    let combined = bytes;
    if (this.partial.length > 0) {
      combined = new Uint8Array(this.partial.length + bytes.length);
      combined.set(this.partial);
      combined.set(bytes, this.partial.length);
    }
    const end = utf8CompleteEnd(combined);
    this.partial = combined.slice(end);
    return this.decoder.decode(combined.subarray(0, end));
  }
}

function utf8CompleteEnd(bytes: Uint8Array): number {
  const { length } = bytes;
  let start = length - 1;
  while (start > 0 && length - start < 4 && (bytes[start] & 0xc0) === 0x80) start--;
  const lead = bytes[start];
  if (lead < 0xc2 || lead > 0xf4) return length;
  const width = lead < 0xe0 ? 2 : lead < 0xf0 ? 3 : 4;
  if (length - start >= width) return length;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(start), { stream: true });
    return start;
  } catch {
    return length;
  }
}

function bufferSize(frame: Frame, size: number): number {
  if (size <= 0) throwError(frame, 'java.lang.IllegalArgumentException', 'Buffer size <= 0');
  return size;
}

function openWriter(frame: Frame, file: Value, className: string, size = INPUT_BUFFER_SIZE): KObject {
  const path = pathOf(file);
  let handle: FileHandle;
  try {
    handle = frame.runtime.io.files.open(pathForOpen(path), { create: 'always', truncate: true, append: false });
  } catch (error) {
    return rethrown(frame, path, error);
  }
  const value = new KObject(libraryClass(className), 0);
  value.native = { writer: new BufferedFileWriter(handle, bufferSize(frame, size)) };
  return value;
}

defineNative('kotlin.io.File.bufferedWriter(java.nio.charset.Charset, Int)', (frame, receiver, [, size]) =>
  openWriter(frame, receiver, 'java.io.BufferedWriter', size as number)
);
defineNative('kotlin.io.File.printWriter()', (frame, receiver) => openWriter(frame, receiver, 'java.io.PrintWriter'));

interface BufferedReaderSource {
  isReady: (frame: Frame) => boolean;
  read: (frame: Frame, operation: (reader: TextReader) => Value) => Value;
}

function openReaderOf(frame: Frame, value: Value): BufferedReaderSource {
  const source = (value as KObject).native?.source as BufferedReaderSource | undefined;
  return source ?? throwError(frame, 'java.io.IOException', 'Stream closed');
}

function writerOf(value: Value): BufferedFileWriter {
  return (value as KObject).native?.writer as BufferedFileWriter;
}

/** The writer of a `BufferedWriter`, which throws once it is closed, as Java's does. */
function openWriterOf(frame: Frame, value: Value): BufferedFileWriter {
  const writer = writerOf(value);
  return writer.isClosed ? throwError(frame, 'java.io.IOException', 'Stream closed') : writer;
}

/** Runs a `PrintWriter`'s operation, which does nothing once it is closed instead of throwing, as Java's does. */
function printing(value: Value, run: (writer: BufferedFileWriter) => void): void {
  const writer = writerOf(value);
  if (!writer.isClosed) run(writer);
}

defineNative('java.io.BufferedReader.readLine()', (frame, receiver) =>
  openReaderOf(frame, receiver).read(frame, (reader) => reader.readLine('buffered') ?? NULL)
);
defineNative('java.io.BufferedReader.read()', (frame, receiver) =>
  openReaderOf(frame, receiver).read(frame, (reader) => reader.read()?.codePointAt(0) ?? -1)
);
defineNative('java.io.BufferedReader.ready()', (frame, receiver) => openReaderOf(frame, receiver).isReady(frame));
defineNative('kotlin.io.BufferedReader.readText()', (frame, receiver) =>
  openReaderOf(frame, receiver).read(frame, (reader) => reader.readRest())
);
defineNative('java.io.BufferedReader.close()', (_frame, receiver) => {
  (receiver as KObject).native = undefined;
});
defineNative('java.io.BufferedWriter.write(String)', (frame, receiver, [text]) => {
  openWriterOf(frame, receiver).write(frame, text as string);
});
defineNative('java.io.BufferedWriter.writeChars(String)', (frame, receiver, [text]) => {
  openWriterOf(frame, receiver).writeChars(frame, text as string);
});
defineNative('java.io.PrintWriter.writeChars(String)', (frame, receiver, [text]) => {
  printing(receiver, (writer) => writer.writeChars(frame, text as string));
});
defineNative('java.io.BufferedWriter.newLine()', (frame, receiver) => {
  openWriterOf(frame, receiver).write(frame, '\n');
});
defineNative('java.io.BufferedWriter.flush()', (frame, receiver) => {
  openWriterOf(frame, receiver).flush(frame);
});
defineNative('java.io.BufferedWriter.close()', (frame, receiver) => {
  writerOf(receiver).close(frame);
});
defineNative('java.io.PrintWriter.print(Any?)', (frame, receiver, [value]) => {
  const text = stringOf(frame, value);
  printing(receiver, (writer) => writer.write(frame, text));
});
defineNative('java.io.PrintWriter.println(Any?)', (frame, receiver, [value]) => {
  const text = stringOf(frame, value);
  printing(receiver, (writer) => {
    writer.write(frame, text);
    writer.write(frame, '\n');
  });
});
defineNative('java.io.PrintWriter.println()', (frame, receiver) => {
  printing(receiver, (writer) => writer.write(frame, '\n'));
});
defineNative('java.io.PrintWriter.flush()', (frame, receiver) => {
  printing(receiver, (writer) => writer.flush(frame));
});
defineNative('java.io.PrintWriter.close()', (frame, receiver) => {
  writerOf(receiver).close(frame);
});
