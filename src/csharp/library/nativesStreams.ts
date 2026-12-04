import type { FileHandle } from '../../interpreter/programIo';
import { defineNatives, type NativeCall, type NativeMethod } from '../natives';
import { type CsArray, type CsObject, type Value } from '../values';
import { checkLock, holdLock } from './fileLocks';
import { FileWriter, throwException, withFiles } from './nativesIo';
import { fullPathOf, pathArgument } from './nativesPath';
import { viewOf } from './nativesSpan';
import { fail, libraryType, newArray, unsupportedCall } from './support';

/**
 * The file streams under StreamWriter and the byte operations of File: a file holds text, which they read and write as
 * its UTF-8 bytes. Bytes that do not decode as UTF-8 have no text to store, so writing them is rejected as unusable,
 * as the grader compares the files a program leaves as text.
 */

const SEEK_ORIGIN = { Begin: 0, Current: 1, End: 2 } as const;

/** The bytes a FileStream holds before it writes them, as .NET's buffer does. */
const BUFFER_SIZE = 4096;

const INVALID_BYTES = 'UTF-8 として正しくないバイト列のファイルへの書き込み';

const encoder = new TextEncoder();

/** The text of bytes that are UTF-8, keeping a byte order mark as a character, or `undefined` for other bytes. */
function decodeUtf8(bytes: Uint8Array): string | undefined {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch (error) {
    if (error instanceof TypeError) return undefined;
    throw error;
  }
}

/** How many bytes at the end begin a character that the bytes do not complete. */
function incompleteTailLength(bytes: Uint8Array): number {
  for (let back = 1; back <= Math.min(3, bytes.length); back++) {
    const byte = bytes[bytes.length - back];
    if ((byte & 0xc0) === 0x80) continue;
    const needed = byte >= 0xf0 ? 4 : byte >= 0xe0 ? 3 : byte >= 0xc0 ? 2 : 1;
    return back < needed ? back : 0;
  }
  return 0;
}

/** What the Stream members read and write: a FileStream's file, or the console's input or output. */
export interface StreamState {
  readonly name: string;
  readonly canRead: boolean;
  readonly canWrite: boolean;
  readonly canSeek: boolean;
  isClosed: boolean;
  position: number;
  readonly length: number;
  read(call: NativeCall, count: number): Uint8Array;
  write(call: NativeCall, bytes: readonly number[]): void;
  writeByte(call: NativeCall, byte: number): void;
  flush(call: NativeCall, isClosing: boolean): void;
  seek(call: NativeCall, offset: number, origin: number): number;
  close(call: NativeCall): void;
}

/** An open FileStream, which reads and writes its file's bytes at its position. */
class FileStreamState implements StreamState {
  readonly canSeek = true;
  position = 0;
  isClosed = false;
  /** The bytes written but not yet stored, from a position of the file, which the stream's buffer holds. */
  private pending: { at: number; bytes: number[] } | undefined;
  /**
   * The bytes written out that begin a character without its end, which the file's text cannot store until a later
   * write completes it; .NET's buffer has written them, so they take none of its room.
   */
  private tail: { at: number; bytes: number[] } | undefined;
  /** The file's text and its bytes when last encoded, which reads reuse while the text stays the same. */
  private encoded: { text: string; bytes: Uint8Array } | undefined;

  constructor(
    readonly name: string,
    private readonly handle: FileHandle,
    readonly canRead: boolean,
    readonly canWrite: boolean,
    /** Where a stream opened to append starts, before which it cannot seek. */
    private readonly appendStart: number | undefined,
    private readonly release: () => void
  ) {
    if (appendStart !== undefined) this.position = appendStart;
  }

  storedBytes(): Uint8Array {
    const text = this.handle.content;
    if (this.encoded?.text !== text) this.encoded = { text, bytes: encoder.encode(text) };
    return this.encoded.bytes;
  }

  /** The length, counting the bytes written but not yet stored, as .NET's buffered stream does. */
  get length(): number {
    const ends = [this.tail, this.pending].map((part) => (part ? part.at + part.bytes.length : 0));
    return Math.max(this.storedBytes().length, ...ends);
  }

  read(call: NativeCall, count: number): Uint8Array {
    this.flush(call, false);
    const bytes = this.storedBytes();
    if (this.position >= bytes.length) return new Uint8Array(0);
    const read = bytes.subarray(this.position, Math.min(bytes.length, this.position + count));
    this.position += read.length;
    return read;
  }

  /**
   * Writes bytes as .NET's buffered stream does: they fill the buffer, which is written once full, and what remains
   * is written at once when it would fill the buffer by itself, or else held.
   */
  write(call: NativeCall, bytes: readonly number[]): void {
    const buffer = this.bufferAtPosition(call);
    let rest = bytes;
    if (buffer.length > 0) {
      const room = BUFFER_SIZE - buffer.length;
      buffer.push(...rest.slice(0, room));
      this.position += Math.min(room, rest.length);
      if (room >= rest.length) return;
      rest = rest.slice(room);
      this.flush(call, false);
    }
    // A character that the written buffer began is held still, before the rest. The bytes go one at a time, as a
    // spread of a large array exceeds the host's limit on arguments.
    const target = this.bufferAtPosition(call);
    for (const byte of rest) target.push(byte);
    this.position += rest.length;
    if (rest.length >= BUFFER_SIZE) this.flush(call, false);
  }

  /** Writes a byte, which .NET's buffered stream adds after writing its buffer once it holds all but one byte. */
  writeByte(call: NativeCall, byte: number): void {
    if (this.bufferAtPosition(call).length >= BUFFER_SIZE - 1) this.flush(call, false);
    this.bufferAtPosition(call).push(byte);
    this.position++;
  }

  /** The bytes held to write at the position, after writing those held for elsewhere. */
  private bufferAtPosition(call: NativeCall): number[] {
    const { pending } = this;
    if (pending && pending.at + pending.bytes.length === this.position) return pending.bytes;
    this.flush(call, false);
    this.pending = { at: this.position, bytes: [] };
    return this.pending.bytes;
  }

  /**
   * Stores the bytes written so far. A character the bytes have only begun waits for the rest while the stream stays
   * open, since a later write may complete it.
   */
  flush(call: NativeCall, isClosing: boolean): void {
    const parts = [this.tail, this.pending].filter(
      (part): part is { at: number; bytes: number[] } => part !== undefined && part.bytes.length > 0
    );
    this.pending = undefined;
    const last = parts.at(-1);
    if (!last || (last === this.tail && !isClosing)) return;
    const stored = this.storedBytes();
    const end = Math.max(stored.length, ...parts.map((part) => part.at + part.bytes.length));
    const bytes = new Uint8Array(end);
    bytes.set(stored);
    for (const part of parts) bytes.set(part.bytes, part.at);
    const unstored = end - Math.min(...parts.map((part) => part.at));
    const endsWithLast = last.at + last.bytes.length === end;
    const kept = isClosing || !endsWithLast ? 0 : Math.min(incompleteTailLength(bytes), unstored);
    const text = decodeUtf8(bytes.subarray(0, end - kept));
    if (text === undefined) unsupportedCall(call, INVALID_BYTES);
    this.handle.replace(text);
    this.tail = kept > 0 ? { at: end - kept, bytes: [...bytes.subarray(end - kept)] } : undefined;
  }

  seek(call: NativeCall, offset: number, origin: number): number {
    this.flush(call, false);
    const base = origin === SEEK_ORIGIN.Begin ? 0 : origin === SEEK_ORIGIN.Current ? this.position : this.length;
    const target = base + offset;
    // Unix's lseek refuses a negative position, which .NET reports with the file's path.
    if (target < 0) throwException(call, 'System.IO.IOException', `Invalid argument : '${this.name}'`);
    if (this.appendStart !== undefined && target < this.appendStart)
      throwException(
        call,
        'System.IO.IOException',
        'Unable seek backward to overwrite data that previously existed in a file opened in Append mode.'
      );
    this.position = target;
    return target;
  }

  close(call: NativeCall): void {
    if (this.isClosed) return;
    this.flush(call, true);
    this.isClosed = true;
    this.release();
  }
}

// ---- Opening ----

// ---- Stream members ----

/** The stream of a receiver, failing with .NET's message for the member when it is closed. */
function openStateOf(call: NativeCall, receiver: Value, closedMessage = 'Cannot access a closed file.'): StreamState {
  const state = (receiver as CsObject).native as StreamState;
  if (state.isClosed) throwException(call, 'System.ObjectDisposedException', closedMessage);
  return state;
}

const CLOSED_STREAM = 'Cannot access a closed Stream.';

function checkCanRead(state: StreamState): void {
  if (!state.canRead) fail('System.NotSupportedException', 'Stream does not support reading.');
}

function checkCanWrite(state: StreamState): void {
  if (!state.canWrite) fail('System.NotSupportedException', 'Stream does not support writing.');
}

/** Checks the buffer, offset, and count of Read and Write, as Stream.ValidateBufferArguments does. */
function bufferArguments(buffer: Value, offset: number, count: number): CsArray {
  if (buffer === undefined) fail('System.ArgumentNullException', 'Value cannot be null.', 'buffer');
  if (offset < 0) fail('System.ArgumentOutOfRangeException', 'Non-negative number required.', 'offset');
  const array = buffer as CsArray;
  if (count < 0 || count > array.values.length - offset)
    fail(
      'System.ArgumentOutOfRangeException',
      'Offset and length were out of bounds for the array or count is greater than the number of elements from index to the end of the source collection.',
      'count'
    );
  return array;
}

const closing: NativeMethod = (call, receiver) => {
  ((receiver as CsObject).native as StreamState).close(call);
};

defineNatives({
  'System.IO.Stream.get_CanRead': (_call, receiver) => {
    const state = (receiver as CsObject).native as StreamState;
    return !state.isClosed && state.canRead;
  },
  'System.IO.Stream.get_CanWrite': (_call, receiver) => {
    const state = (receiver as CsObject).native as StreamState;
    return !state.isClosed && state.canWrite;
  },
  'System.IO.Stream.get_CanSeek': (_call, receiver) => {
    const state = (receiver as CsObject).native as StreamState;
    return !state.isClosed && state.canSeek;
  },
  'System.IO.Stream.get_Length': (call, receiver) => BigInt(openStateOf(call, receiver).length),
  'System.IO.Stream.get_Position': (call, receiver) => BigInt(openStateOf(call, receiver).position),
  'System.IO.Stream.set_Position': (call, receiver, [value]) => {
    const position = Number(value as bigint);
    if (position < 0) fail('System.ArgumentOutOfRangeException', 'Non-negative number required.', 'value');
    openStateOf(call, receiver).seek(call, position, SEEK_ORIGIN.Begin);
  },
  'System.IO.Stream.ReadByte': (call, receiver) => {
    const state = openStateOf(call, receiver, CLOSED_STREAM);
    checkCanRead(state);
    const [byte] = state.read(call, 1);
    return byte ?? -1;
  },
  'System.IO.Stream.WriteByte': (call, receiver, [value]) => {
    const state = openStateOf(call, receiver, CLOSED_STREAM);
    checkCanWrite(state);
    state.writeByte(call, value as number);
  },
  'System.IO.Stream.Read(byte[], int, int)': (call, receiver, [buffer, offset, count]) => {
    const array = bufferArguments(buffer as Value, offset as number, count as number);
    const state = openStateOf(call, receiver);
    checkCanRead(state);
    const bytes = state.read(call, count as number);
    for (const [index, byte] of bytes.entries()) array.values[(offset as number) + index] = byte;
    return bytes.length;
  },
  // The span overloads read into and write from the array that the span views, as the program converts one to a span.
  'System.IO.Stream.Read(Span<byte>)': (call, receiver, [buffer]) => {
    const view = viewOf(buffer as Value);
    const state = openStateOf(call, receiver);
    checkCanRead(state);
    const bytes = state.read(call, view.length);
    for (const [index, byte] of bytes.entries()) (view.values as Value[])[view.start + index] = byte;
    return bytes.length;
  },
  'System.IO.Stream.Write(ReadOnlySpan<byte>)': (call, receiver, [buffer]) => {
    const view = viewOf(buffer as Value);
    const state = openStateOf(call, receiver);
    checkCanWrite(state);
    state.write(call, view.values.slice(view.start, view.start + view.length) as number[]);
  },
  'System.IO.Stream.Write(byte[], int, int)': (call, receiver, [buffer, offset, count]) => {
    const array = bufferArguments(buffer as Value, offset as number, count as number);
    const state = openStateOf(call, receiver);
    checkCanWrite(state);
    state.write(call, array.values.slice(offset as number, (offset as number) + (count as number)) as number[]);
  },
  'System.IO.Stream.Seek': (call, receiver, [offset, origin]) => {
    const from = origin as number;
    if (from < SEEK_ORIGIN.Begin || from > SEEK_ORIGIN.End)
      fail('System.ArgumentException', 'Invalid seek origin.', 'origin');
    return BigInt(openStateOf(call, receiver).seek(call, Number(offset as bigint), from));
  },
  'System.IO.Stream.Flush': (call, receiver) => {
    openStateOf(call, receiver).flush(call, false);
  },
  'System.IO.Stream.Close': closing,
  'System.IO.Stream.Dispose': closing,
  'System.IO.FileStream.get_Name': (_call, receiver) => ((receiver as CsObject).native as FileStreamState).name,
});

// ---- Readers and writers on streams ----

/**
 * A StreamWriter on a file it opens by its path, through a FileStream as .NET's does, sharing the file with readers
 * and writers that share it too, and starting with a byte order mark when `encoding` is given (the library's one
 * Encoding, UTF-8) and the file is empty.
 */
export function openFileWriter(call: NativeCall, path: string, append: boolean, encoding?: Value): FileWriter {
  checkLock(call, path, 'shared');
  const files = call.frame.runtime.io.files;
  const handle = withFiles(call, () => files.open(path, { create: 'always', truncate: !append, append }));
  const appendStart = append ? encoder.encode(handle.content).length : undefined;
  const state = new FileStreamState(
    fullPathOf(path),
    handle,
    false,
    true,
    appendStart,
    holdLock(handle.file, 'shared')
  );
  return writerOn(state, encoding);
}

/** A StreamWriter on a stream, which closes the stream when it is closed. */
function writerOn(state: StreamState, encoding: Value): FileWriter {
  // The stream may be closed under the writer, which .NET's then fails to write to as the stream's own members do.
  const open = (sinkCall: NativeCall): StreamState => {
    if (state.isClosed) throwException(sinkCall, 'System.ObjectDisposedException', CLOSED_STREAM);
    return state;
  };
  const sink = {
    write: (text: string, writeCall: NativeCall) => {
      open(writeCall).write(writeCall, [...encoder.encode(text)]);
    },
    flush: (flushCall: NativeCall) => {
      open(flushCall).flush(flushCall, false);
    },
  };
  // .NET's StreamWriter writes the byte order mark at a seekable stream's start, and always to another stream.
  const writer = new FileWriter(sink, encoding !== undefined && (!state.canSeek || state.position === 0));
  writer.onClose = (closeCall) => {
    state.close(closeCall);
  };
  return writer;
}

// ---- File's bytes ----

function bytesArgument(bytes: Value): CsArray {
  if (bytes === undefined) fail('System.ArgumentNullException', 'Value cannot be null.', 'bytes');
  return bytes as CsArray;
}

function writeBytes(call: NativeCall, path: Value, bytes: Value, append: boolean): void {
  const target = pathArgument(path);
  const array = bytesArgument(bytes);
  const text = decodeUtf8(Uint8Array.from(array.values as number[]));
  if (text === undefined) unsupportedCall(call, INVALID_BYTES);
  checkLock(call, target, 'shared');
  const files = call.frame.runtime.io.files;
  withFiles(call, () => files.open(target, { create: 'always', truncate: !append, append }).write(text));
}

defineNatives({
  'System.IO.File.ReadAllBytes': (call, _receiver, [path]) => {
    const target = pathArgument(path as Value);
    checkLock(call, target, 'shared');
    const files = call.frame.runtime.io.files;
    const bytes = encoder.encode(withFiles(call, () => files.readFile(target)));
    return newArray(call, libraryType(call, 'System.Byte'), [...bytes]);
  },
  'System.IO.File.WriteAllBytes': (call, _receiver, [path, bytes]) => {
    writeBytes(call, path as Value, bytes as Value, false);
  },
  'System.IO.File.AppendAllBytes': (call, _receiver, [path, bytes]) => {
    writeBytes(call, path as Value, bytes as Value, true);
  },
});
