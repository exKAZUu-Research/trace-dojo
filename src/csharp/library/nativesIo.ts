// code-gauge-allow-file fileNcss -- The TextWriter, TextReader, File, Directory, and Console redirection natives share the writer and reader states.
import { ExecutionLimitError, LIMITS } from '../../interpreter/limits';
import {
  type FileHandle,
  FileSystemError,
  type OutputChannel,
  parentOf,
  resolvePath,
  type TextReader,
} from '../../interpreter/programIo';
import { defineNatives, type NativeCall, type NativeMethod } from '../natives';
import { exceptionText } from '../objects';
import { CsThrow, type ExceptionState, type NativeState } from '../runtime';
import type { MethodSymbol, Type } from '../types';
import { CsObject, isString, type Value } from '../values';
import { type ConsoleRedirection, forwardTo, redirectionOf } from './consoleRedirection';
import { checkUnheld, holdLock } from './fileLocks';
import { iterate } from './iteration';
import { listAsyncEnumerable } from './nativesAsyncStreams';
import { charBufferRange, writeText } from './nativesCore';
import { deferredSequence } from './nativesLinq';
import { fullPathOf, pathArgument, valueText } from './nativesPath';
import { utf8Encoding } from './nativesSpan';
import { openFileWriter } from './nativesStreams';
import { appendToBuilder, builderText, newStringBuilder } from './nativesString';
import { callImplementation, evaluatorOf, fail, failNull, libraryType, newArray, unsupportedCall } from './support';

/** Where a TextWriter's text goes: the console, a file, or a string. */
interface WriterState {
  /** The writer's type name, which an ObjectDisposedException names. */
  readonly name: string;
  isClosed: boolean;
  write(text: string, call: NativeCall): void;
  flush(call: NativeCall): void;
  /** Releases what the writer holds open, once it is closed. */
  onClose?: (call: NativeCall) => void;
}

/** What a TextReader reads: standard input, a file, or a string. */
export interface ReaderState {
  readonly name: string;
  readonly reader: TextReader;
  isClosed: boolean;
  onClose?: (call: NativeCall) => void;
}

/** Where a StreamWriter's encoded text goes: its file's text. */
export interface TextSink {
  write(text: string, call: NativeCall): void;
  flush?(call: NativeCall): void;
}

class ConsoleWriter implements WriterState {
  readonly name = 'TextWriter';
  isClosed = false;

  constructor(private readonly channel: OutputChannel) {}

  write(text: string): void {
    this.channel.write(text);
  }

  flush(): void {}
}

class StringWriterState implements WriterState, NativeState {
  readonly name = 'StringWriter';
  isClosed = false;
  private ownText = '';
  /**
   * The StringBuilder that `GetStringBuilder` gave, which holds the text from then on, as .NET's writer writes into
   * one; it is made only then, so that a writer whose builder the program never sees stays a plain text.
   */
  private builder: CsObject | undefined;

  get text(): string {
    return this.builder ? builderText(this.builder) : this.ownText;
  }

  write(text: string, call: NativeCall): void {
    if (this.builder) {
      appendToBuilder(call, this.builder, text);
      return;
    }
    call.frame.runtime.allocateString(this.ownText.length + text.length, text.length);
    this.ownText += text;
  }

  flush(): void {}

  builderOf(call: NativeCall): CsObject {
    this.builder ??= newStringBuilder(call, this.ownText);
    return this.builder;
  }

  references(): Value[] {
    return this.builder ? [this.builder] : [];
  }
}

/** The characters a StreamWriter holds before it encodes them. */
const CHAR_BUFFER_SIZE = 1024;

/**
 * A StreamWriter. .NET's holds 1024 characters and hands them encoded to its stream, a file's buffering its bytes in
 * turn, so what the file shows before `Flush` or `Dispose` follows both buffers, and what a program never flushes is
 * lost when it ends.
 */
export class FileWriter implements WriterState {
  readonly name = 'StreamWriter';
  isClosed = false;
  autoFlush = false;
  onClose?: (call: NativeCall) => void;
  private chars = '';
  /** The byte order mark yet to write, which goes out with the first flush, even of no text, as .NET writes it. */
  private preamble: string;

  /** @param preamble Whether the text starts with a byte order mark, as Encoding.UTF8 writes one at an empty file's start. */
  constructor(
    private readonly sink: TextSink,
    preamble: boolean
  ) {
    this.preamble = preamble ? BYTE_ORDER_MARK : '';
  }

  write(text: string, call: NativeCall): void {
    let rest = text;
    while (rest.length > 0) {
      // The buffer is encoded when it is full and more characters come, as StreamWriter.Write does it.
      if (this.chars.length === CHAR_BUFFER_SIZE) this.encodeChars(call);
      const taken = rest.slice(0, CHAR_BUFFER_SIZE - this.chars.length);
      this.chars += taken;
      rest = rest.slice(taken.length);
    }
    // AutoFlush flushes the stream but not the encoder, which keeps a high surrogate for the low one that follows.
    if (this.autoFlush) this.flush(call, false);
  }

  flush(call: NativeCall, flushesEncoder = true): void {
    this.encodeChars(call);
    // A high surrogate that no low one followed cannot be encoded, which .NET reports with an exception this grader lacks.
    if (flushesEncoder && this.chars !== '')
      unsupportedCall(call, 'StreamWriter での対になっていないサロゲートの書き込み');
    this.writePreamble(call);
    this.sink.flush?.(call);
  }

  private encodeChars(call: NativeCall): void {
    if (this.chars === '') return;
    let chunk = this.chars;
    // The encoder keeps a high surrogate at the end for the low one that follows.
    const keepsSurrogate = /[\uD800-\uDBFF]$/u.test(chunk);
    if (keepsSurrogate) chunk = chunk.slice(0, -1);
    if (!chunk.isWellFormed()) unsupportedCall(call, 'StreamWriter での対になっていないサロゲートの書き込み');
    this.chars = keepsSurrogate ? this.chars.slice(-1) : '';
    this.writePreamble(call);
    this.sink.write(chunk, call);
  }

  private writePreamble(call: NativeCall): void {
    if (this.preamble === '') return;
    this.sink.write(this.preamble, call);
    this.preamble = '';
  }
}

/** U+FEFF, whose UTF-8 bytes at a file's start mark it as UTF-8 and which .NET's readers skip there. */
export const BYTE_ORDER_MARK = '\uFEFF';

// ---- Errors ----

export function throwException(call: NativeCall, fullName: string, message: string, fileName?: string): never {
  const exception = call.frame.runtime.createException(fullName, message);
  if (fileName !== undefined) (exception.native as ExceptionState).fileName = fileName;
  throw new CsThrow(exception);
}

/** Throws the .NET exception of a failed file system operation, with the full path .NET's messages show. */
export function failFileSystem(call: NativeCall, error: unknown, target: 'file' | 'directory' = 'file'): never {
  if (!(error instanceof FileSystemError)) throw error;
  const full = resolvePath(error.path);
  const files = call.frame.runtime.io.files;
  switch (error.code) {
    case 'ENOENT': {
      if (target === 'file' && files.kindOf(parentOf(full)) === 'directory')
        throwException(call, 'System.IO.FileNotFoundException', `Could not find file '${full}'.`, full);
      return throwException(
        call,
        'System.IO.DirectoryNotFoundException',
        `Could not find a part of the path '${full}'.`
      );
    }
    case 'ENOTDIR': {
      return throwException(
        call,
        'System.IO.DirectoryNotFoundException',
        `Could not find a part of the path '${full}'.`
      );
    }
    case 'EISDIR': {
      return throwException(call, 'System.UnauthorizedAccessException', `Access to the path '${full}' is denied.`);
    }
    case 'EEXIST': {
      return throwException(call, 'System.IO.IOException', `The file '${full}' already exists.`);
    }
    case 'ENOTEMPTY': {
      return throwException(call, 'System.IO.IOException', `Directory not empty : '${full}'`);
    }
    case 'EINVAL': {
      return throwException(call, 'System.IO.IOException', `Invalid argument : '${full}'`);
    }
  }
}

export function withFiles<T>(call: NativeCall, run: () => T, target: 'file' | 'directory' = 'file'): T {
  try {
    return run();
  } catch (error) {
    return failFileSystem(call, error, target);
  }
}

// ---- Writers and readers ----

function writerOf(call: NativeCall, receiver: Value): WriterState {
  const state = (receiver as CsObject).native as WriterState;
  if (state.isClosed) failClosed(call, 'Cannot write to a closed TextWriter.', state.name);
  return state;
}

function readerOf(call: NativeCall, receiver: Value): ReaderState {
  const state = (receiver as CsObject).native as ReaderState;
  if (state.isClosed) failClosed(call, 'Cannot read from a closed TextReader.', state.name);
  return state;
}

/**
 * The ObjectDisposedException of a closed reader or writer, which names a stream's reader or writer; .NET's
 * StringReader and StringWriter throw theirs without an object name.
 */
function failClosed(call: NativeCall, message: string, name: string): never {
  const isOnString = name === 'StringReader' || name === 'StringWriter';
  return throwException(
    call,
    'System.ObjectDisposedException',
    isOnString ? message : `${message}\nObject name: '${name}'.`
  );
}

const close: NativeMethod = (call, receiver) => {
  const state = (receiver as CsObject).native as WriterState | ReaderState;
  if (state.isClosed) return;
  // The console's writers and reader stay open, as .NET's do.
  const staysOpen = state instanceof ConsoleWriter || state.name === 'TextReader';
  // .NET marks a writer closed even when its last flush fails, so later writes fail and closing again does nothing.
  try {
    if ('flush' in state) state.flush(call);
  } finally {
    if (!staysOpen) state.isClosed = true;
  }
  if (!staysOpen) state.onClose?.(call);
};

/** `Close()` and `Dispose()`, which call the virtual `Dispose(true)` that a program's subclass may override. */
function disposeVirtually(typeName: string): NativeMethod {
  return (call, receiver) => {
    const method = call.frame.runtime.library
      .typeNamed(typeName)
      .methods.find((candidate) => candidate.name === 'Dispose' && candidate.parameters.length === 1) as MethodSymbol;
    callImplementation(call, method, receiver, [true]);
  };
}

/** `Dispose(bool)`, which closes the writer or reader when called from `Dispose()` or `Close()`. */
const disposing: NativeMethod = (call, receiver, [isDisposing]) => {
  if (isDisposing) close(call, receiver, []);
};

const writing =
  (newline: boolean): NativeMethod =>
  (call, receiver, args) => {
    const writer = writerOf(call, receiver);
    writer.write(writeText(call, args as Value[]) + (newline ? '\n' : ''), call);
  };

export function newWriter(call: NativeCall, typeName: string, state: WriterState): CsObject {
  const writer = new CsObject(libraryType(call, typeName), []);
  writer.native = state;
  return writer;
}

/** A StreamReader on a file it opens by its path, which skips a byte order mark at the file's start. */
export function openFileReader(call: NativeCall, path: string): ReaderState {
  const io = call.frame.runtime.io;
  const reader = withFiles(call, () => io.openReader(path));
  if (reader.position === 0 && reader.text.startsWith(BYTE_ORDER_MARK)) reader.position = 1;
  const file = io.files.fileOf(path);
  return {
    name: 'StreamReader',
    reader,
    isClosed: false,
    onClose: file && holdLock(file),
  };
}

export function newReader(call: NativeCall, typeName: string, state: ReaderState): CsObject {
  const reader = new CsObject(libraryType(call, typeName), []);
  reader.native = state;
  return reader;
}

const consoleWriters = new WeakMap<object, Record<string, CsObject>>();

/** `Console.Out`, `Console.Error`, and `Console.In`, one object each per run. */
function consoleObject(call: NativeCall, which: 'stdout' | 'stderr' | 'stdin'): CsObject {
  const runtime = call.frame.runtime;
  let objects = consoleWriters.get(runtime);
  if (!objects) {
    objects = {};
    consoleWriters.set(runtime, objects);
  }
  objects[which] ??=
    which === 'stdin'
      ? newReader(call, 'System.IO.TextReader', {
          name: 'TextReader',
          reader: runtime.io.stdin.reader,
          isClosed: false,
        })
      : newWriter(call, 'System.IO.TextWriter', new ConsoleWriter(runtime.io[which]));
  return objects[which];
}

/** `Console.SetOut`, `SetError`, or `SetIn`, after which Console's members use the given writer or reader. */
const redirect =
  (which: keyof ConsoleRedirection, paramName: string): NativeMethod =>
  (call, _receiver, [target]) => {
    if (target === undefined) failNull(paramName);
    redirectionOf(call)[which] = target as CsObject;
    return;
  };

function readLineOf(reader: TextReader): string | undefined {
  return reader.readLine();
}

function readCharOf(reader: TextReader): number {
  const char = reader.read();
  return char === undefined ? -1 : (char.codePointAt(0) as number);
}

/** Up to `count` characters, fewer only at the end of the text, as `ReadBlock` reads until it has them all. */
function readBlockOf(call: NativeCall, reader: TextReader, count: number): string {
  let text = '';
  while (text.length < count && !reader.isAtEnd) {
    const part = reader.text.slice(reader.position, reader.position + count - text.length);
    reader.position += part.length;
    text += part;
  }
  call.frame.runtime.spend(Math.ceil((text.length + 1) / 64));
  return text;
}

function peekCharOf(reader: TextReader): number {
  // Peek returns a UTF-16 code unit, as a .NET char is one.
  // oxlint-disable-next-line unicorn/prefer-code-point
  return reader.isAtEnd ? -1 : reader.text.charCodeAt(reader.position);
}

/** The lines of a text as `ReadLine` reads them: a final line terminator ends the last line. */
function linesOf(call: NativeCall, text: string): string[] {
  return [...readLines(call, text)];
}

function readLines(call: NativeCall, text: string): Generator<string> {
  return readerLines(call.frame.runtime.io.textReader(text));
}

/** The lines a reader reads, skipping a byte order mark at its start when it first reads, as .NET's readers do. */
function* readerLines(reader: TextReader): Generator<string> {
  if (reader.position === 0 && reader.text.startsWith(BYTE_ORDER_MARK)) reader.position = 1;
  for (let line = reader.readLine(); line !== undefined; line = reader.readLine()) yield line;
}

function stringArray(call: NativeCall, values: string[]): Value {
  return newArray(call, libraryType(call, 'System.String'), values);
}

defineNatives({
  'System.Console.get_Out': (call) => redirectionOf(call).out ?? consoleObject(call, 'stdout'),
  'System.Console.get_Error': (call) => redirectionOf(call).error ?? consoleObject(call, 'stderr'),
  'System.Console.get_In': (call) => redirectionOf(call).in ?? consoleObject(call, 'stdin'),
  'System.Console.SetOut': redirect('out', 'newOut'),
  'System.Console.SetError': redirect('error', 'newError'),
  'System.Console.SetIn': redirect('in', 'newIn'),
  'System.Console.ReadLine': (call, _receiver, args) => {
    const redirected = redirectionOf(call).in;
    if (redirected) return forwardTo(call, redirected, 'System.IO.TextReader', args);
    return readLineOf(call.frame.runtime.io.stdin.reader);
  },
  'System.Console.Read': (call, _receiver, args) => {
    const redirected = redirectionOf(call).in;
    if (redirected) return forwardTo(call, redirected, 'System.IO.TextReader', args);
    return readCharOf(call.frame.runtime.io.stdin.reader);
  },

  'System.IO.TextWriter.Write': writing(false),
  'System.IO.TextWriter.WriteLine': writing(true),
  'System.IO.TextWriter.Flush': (call, receiver) => {
    // A StringWriter has nothing to flush, so .NET's does nothing even once it is closed, nor does a program's writer.
    const state = (receiver as CsObject).native;
    if (state === undefined || state instanceof StringWriterState) return;
    writerOf(call, receiver).flush(call);
  },
  // The console's writers and a StreamWriter write UTF-8; a StringWriter's UnicodeEncoding is not in the library.
  'System.IO.TextWriter.get_Encoding': (call) => utf8Encoding(call),
  'System.IO.StreamWriter.get_Encoding': (call) => utf8Encoding(call),
  'System.IO.StringWriter.get_Encoding': (call) => unsupportedCall(call, 'StringWriter.Encoding'),
  'System.IO.TextWriter.Close': disposeVirtually('System.IO.TextWriter'),
  'System.IO.TextWriter.Dispose()': disposeVirtually('System.IO.TextWriter'),
  'System.IO.TextWriter.Dispose(bool)': disposing,
  'System.IO.StreamWriter..ctor(string)': (call, receiver, [path]) => {
    (receiver as CsObject).native = openFileWriter(call, pathArgument(path as Value), false);
  },
  'System.IO.StreamWriter..ctor(string, bool)': (call, receiver, [path, append]) => {
    (receiver as CsObject).native = openFileWriter(call, pathArgument(path as Value), append as boolean);
  },
  'System.IO.StreamWriter..ctor(string, bool, Encoding?)': (call, receiver, args) => {
    const [path, append] = args as Value[];
    const target = pathArgument(path as Value);
    // A null encoding is UTF-8 without a byte order mark, as for the overloads without one.
    (receiver as CsObject).native = openFileWriter(call, target, append as boolean, args[2] as Value);
  },
  'System.IO.StreamWriter.get_AutoFlush': (_call, receiver) => ((receiver as CsObject).native as FileWriter).autoFlush,
  'System.IO.StreamWriter.set_AutoFlush': (call, receiver, [value]) => {
    const writer = writerOf(call, receiver) as FileWriter;
    writer.autoFlush = value as boolean;
    if (writer.autoFlush) writer.flush(call, false);
  },
  'System.IO.StringWriter..ctor': (_call, receiver) => {
    (receiver as CsObject).native = new StringWriterState();
  },
  'System.IO.StringWriter.ToString': (_call, receiver) => ((receiver as CsObject).native as StringWriterState).text,
  'System.IO.StringWriter.GetStringBuilder': (call, receiver) =>
    ((receiver as CsObject).native as StringWriterState).builderOf(call),

  'System.IO.TextReader.ReadLine': (call, receiver) => readLineOf(readerOf(call, receiver).reader),
  'System.IO.TextReader.Read': (call, receiver) => readCharOf(readerOf(call, receiver).reader),
  'System.IO.TextReader.Peek': (call, receiver) => peekCharOf(readerOf(call, receiver).reader),
  'System.IO.TextReader.ReadToEnd': (call, receiver) => readerOf(call, receiver).reader.readRest(),
  'System.IO.TextReader.ReadBlock': (call, receiver, args) => {
    const [buffer, index, count] = charBufferRange(call, args);
    const text = readBlockOf(call, readerOf(call, receiver).reader, count);
    // oxlint-disable-next-line unicorn/prefer-code-point -- A char is a UTF-16 code unit.
    for (let offset = 0; offset < text.length; offset++) buffer.values[index + offset] = text.charCodeAt(offset);
    return text.length;
  },
  'System.IO.TextReader.Close': disposeVirtually('System.IO.TextReader'),
  'System.IO.TextReader.Dispose()': disposeVirtually('System.IO.TextReader'),
  'System.IO.TextReader.Dispose(bool)': disposing,
  'System.IO.StreamReader..ctor(string)': (call, receiver, [path]) => {
    (receiver as CsObject).native = openFileReader(call, pathArgument(path as Value));
  },
  'System.IO.StreamReader..ctor(string, Encoding?)': (call, receiver, args) => {
    (receiver as CsObject).native = openFileReader(call, pathArgument(args[0] as Value));
  },
  'System.IO.StreamReader.get_EndOfStream': (call, receiver) => readerOf(call, receiver).reader.isAtEnd,
  'System.IO.StringReader..ctor': (call, receiver, [text]) => {
    if (text === undefined) fail('System.ArgumentNullException', 'Value cannot be null.', 's');
    const reader = call.frame.runtime.io.textReader(valueText(text as Value));
    (receiver as CsObject).native = {
      name: 'StringReader',
      reader,
      isClosed: false,
    } satisfies ReaderState;
  },
});

// ---- File ----

/** Writes a text to a file, after a byte order mark when `encoding` is given and the file is empty. */
function writeFile(call: NativeCall, path: string, text: string, append: boolean, encoding?: Value): void {
  if (!text.isWellFormed()) unsupportedCall(call, 'ファイルへの対になっていないサロゲートの書き込み');
  const handle = openForWriting(call, path, append);
  handle.write(encoding !== undefined && handle.content === '' ? `${BYTE_ORDER_MARK}${text}` : text);
}

/** A file opened for a writer, which cannot be a standard stream such as `/dev/stdout`. */
export function openForWriting(call: NativeCall, path: string, append: boolean): FileHandle {
  const files = call.frame.runtime.io.files;
  return withFiles(call, () => {
    if (files.resolveStreamPath(path) !== undefined) unsupportedCall(call, `標準ストリーム '${path}' への書き込み`);
    return files.open(path, { create: 'always', truncate: !append, append });
  });
}

/**
 * The encoding argument of an overload that takes one, which can only be Encoding.UTF8, the library's one encoding,
 * or `undefined` for an overload without one.
 */
export function encodingArgument(call: NativeCall, args: readonly unknown[], index: number): Value {
  const parameter = call.method.parameters[index]?.type;
  if (parameter?.kind !== 'named' || parameter.symbol.fullName !== 'System.Text.Encoding') return undefined;
  const encoding = args[index] as Value;
  if (encoding === undefined) fail('System.ArgumentNullException', 'Value cannot be null.', 'encoding');
  return encoding;
}

function textArgument(value: Value): string {
  return value === undefined ? '' : valueText(value);
}

function linesText(call: NativeCall, lines: Value): string {
  if (lines === undefined) fail('System.ArgumentNullException', 'Value cannot be null.', 'contents');
  const parts: string[] = [];
  let length = 0;
  for (const line of iterate(call, lines, 'contents')) {
    const part = `${line === undefined ? '' : valueText(line)}\n`;
    length += part.length;
    // Text longer than the files can hold never gets written, so it stops before it is built.
    if (length > LIMITS.maxStoredLength) throw new ExecutionLimitError('storage');
    parts.push(part);
  }
  return parts.join('');
}

/** The text a path holds, where `/dev/stdin` gives what remains of standard input, as a StreamReader on it does. */
export function readFileText(call: NativeCall, target: string): string {
  const { files, stdin } = call.frame.runtime.io;
  return withFiles(call, () =>
    files.resolveStreamPath(target) === 'stdin' ? stdin.reader.readRest() : files.readFile(target)
  );
}

/** The text of a file, without the byte order mark that .NET's readers skip at its start. */
function readFile(call: NativeCall, path: Value, args: readonly unknown[] = []): string {
  const target = pathArgument(path);
  encodingArgument(call, args, 1);
  const text = readFileText(call, target);
  return text.startsWith(BYTE_ORDER_MARK) ? text.slice(1) : text;
}

/** Deletes a file, where a file that is not there is no error, but a missing directory on its path is. */
export function deleteFile(call: NativeCall, target: string): void {
  const files = call.frame.runtime.io.files;
  if (files.kindOf(target) === undefined) {
    if (files.kindOf(parentOf(target)) !== 'directory') failFileSystem(call, new FileSystemError('ENOTDIR', target));
    return;
  }
  withFiles(call, () => files.remove(target, 'file'));
}

export function copyFile(call: NativeCall, from: Value, to: Value, overwrite: boolean): void {
  const files = call.frame.runtime.io.files;
  const source = pathArgument(from, 'sourceFileName');
  const target = pathArgument(to, 'destFileName');
  const text = withFiles(call, () => files.readFile(source));
  const existing = files.kindOf(target);
  if (existing === 'directory') unsupportedCall(call, 'ディレクトリへの File.Copy');
  if (existing === 'file' && !overwrite) failFileSystem(call, new FileSystemError('EEXIST', target));
  if (resolvePath(source) === resolvePath(target)) unsupportedCall(call, 'ファイル自身への File.Copy');
  checkUnheld(call, target);
  writeFile(call, target, text, false);
}

export function moveFile(call: NativeCall, from: Value, to: Value, overwrite: boolean): void {
  const files = call.frame.runtime.io.files;
  const source = pathArgument(from, 'sourceFileName');
  const target = pathArgument(to, 'destFileName');
  const kind = files.kindOf(source);
  if (kind === 'directory') unsupportedCall(call, 'ディレクトリの File.Move');
  if (kind !== 'file') failFileSystem(call, new FileSystemError('ENOENT', source));
  if (resolvePath(source) === resolvePath(target)) unsupportedCall(call, 'ファイル自身への File.Move');
  const existing = files.kindOf(target);
  if (existing === 'directory') unsupportedCall(call, 'ディレクトリへの File.Move');
  if (existing === 'file' && !overwrite) failFileSystem(call, new FileSystemError('EEXIST', target));
  withFiles(call, () => files.rename(source, target));
}

/**
 * How each enumeration of `ReadLines` or `ReadLinesAsync` reads lines as it moves, from a reader it opens anew, as
 * .NET's does; a file that cannot be opened fails at the call, as .NET opens it there. Standard input is one stream,
 * so the call reads nothing of it and each enumeration continues where reading it has reached.
 */
function fileLines(call: NativeCall, args: unknown[]): () => Iterable<Value> {
  const path = pathArgument(args[0] as Value);
  encodingArgument(call, args, 1);
  const { io } = call.frame.runtime;
  const isStdin = withFiles(call, () => io.files.resolveStreamPath(path) === 'stdin');
  if (!isStdin) withFiles(call, () => io.files.openForReading(path));
  return () => readerLines(isStdin ? io.stdin.reader : withFiles(call, () => io.openReader(path)));
}

defineNatives({
  'System.IO.File.Exists': (call, _receiver, [path]) => {
    if (!isString(path as Value) || valueText(path as Value) === '') return false;
    const { files } = call.frame.runtime.io;
    const text = valueText(path as Value);
    try {
      if (files.resolveStreamPath(text) !== undefined) return true;
    } catch {
      return false;
    }
    return files.kindOf(text) === 'file';
  },
  'System.IO.File.ReadAllText': (call, _receiver, args) => readFile(call, args[0] as Value, args),
  'System.IO.File.ReadAllLines': (call, _receiver, args) =>
    stringArray(call, linesOf(call, readFile(call, args[0] as Value, args))),
  'System.IO.File.ReadLinesAsync': (call, _receiver, args) =>
    listAsyncEnumerable(call, libraryType(call, 'System.String'), fileLines(call, args), args.at(-1) as Value),
  'System.IO.File.ReadLines': (call, _receiver, args) => {
    const lines = fileLines(call, args);
    return deferredSequence(call, libraryType(call, 'System.String'), 'System.IO.ReadLinesIterator', lines);
  },
  'System.IO.File.WriteAllText': (call, _receiver, args) => {
    const [path, text] = args as Value[];
    const target = pathArgument(path);
    writeFile(call, target, textArgument(text), false, encodingArgument(call, args, 2));
  },
  'System.IO.File.WriteAllLines': (call, _receiver, args) => {
    const [path, lines] = args as Value[];
    const target = pathArgument(path);
    const text = linesText(call, lines);
    writeFile(call, target, text, false, encodingArgument(call, args, 2));
  },
  'System.IO.File.AppendAllText': (call, _receiver, args) => {
    const [path, text] = args as Value[];
    const target = pathArgument(path);
    writeFile(call, target, textArgument(text), true, encodingArgument(call, args, 2));
  },
  'System.IO.File.AppendAllLines': (call, _receiver, args) => {
    const [path, lines] = args as Value[];
    const target = pathArgument(path);
    const text = linesText(call, lines);
    writeFile(call, target, text, true, encodingArgument(call, args, 2));
  },
  'System.IO.File.Delete': (call, _receiver, [path]) => {
    deleteFile(call, pathArgument(path as Value));
  },
  'System.IO.File.Copy(string, string)': (call, _receiver, [from, to]) => {
    copyFile(call, from as Value, to as Value, false);
  },
  'System.IO.File.Copy(string, string, bool)': (call, _receiver, [from, to, overwrite]) => {
    copyFile(call, from as Value, to as Value, overwrite as boolean);
  },
  'System.IO.File.Move(string, string)': (call, _receiver, [from, to]) => {
    moveFile(call, from as Value, to as Value, false);
  },
  'System.IO.File.Move(string, string, bool)': (call, _receiver, [from, to, overwrite]) => {
    moveFile(call, from as Value, to as Value, overwrite as boolean);
  },
  'System.IO.File.OpenText': (call, _receiver, [path]) =>
    newReader(call, 'System.IO.StreamReader', openFileReader(call, pathArgument(path as Value))),
  'System.IO.File.CreateText': (call, _receiver, [path]) =>
    newWriter(call, 'System.IO.StreamWriter', openFileWriter(call, pathArgument(path as Value), false)),
  'System.IO.File.AppendText': (call, _receiver, [path]) =>
    newWriter(call, 'System.IO.StreamWriter', openFileWriter(call, pathArgument(path as Value), true)),
});

// ---- Directory ----

/** The pattern of the overloads without one, which list every entry. */
export const ALL = Symbol('all entries');

/**
 * Whether a name matches a search pattern of at most one `*` and no `?`, where plain matching gives .NET's result;
 * `*.*` matches every name, as in .NET.
 */
function matchesPattern(name: string, pattern: string): boolean {
  if (pattern === '*.*') return true;
  const [before, after] = pattern.split('*');
  if (after === undefined) return name === pattern;
  return name.length >= before.length + after.length && name.startsWith(before) && name.endsWith(after);
}

/**
 * Whether .NET reads a search pattern as plain text with at most one `*`: one with `?`, a second `*`, a `.` right before
 * the `*`, or a trailing `.` takes Win32 rules this grader does not follow.
 */
function isPlainPattern(pattern: string): boolean {
  if (pattern === '*.*') return true;
  if (pattern.includes('?') || pattern.split('*').length > 2) return false;
  return !pattern.includes('.*') && !pattern.endsWith('.');
}

/** The search pattern and whether to search subdirectories, of an overload with or without them, by their names. */
export function searchOf(
  call: NativeCall,
  args: readonly unknown[]
): { pattern: Value | typeof ALL; recursive: boolean } {
  const index = (name: string): number => call.method.parameters.findIndex((parameter) => parameter.name === name);
  const patternIndex = index('searchPattern');
  const optionIndex = index('searchOption');
  const option = optionIndex === -1 ? 0 : (args[optionIndex] as number);
  if (option !== 0 && option !== 1)
    fail('System.ArgumentOutOfRangeException', 'Enum value was out of legal range.', 'searchOption');
  return {
    pattern: patternIndex === -1 ? ALL : (args[patternIndex] as Value),
    recursive: option === 1,
  };
}

const directoryEntries =
  (kind?: 'file' | 'directory', isDeferred = false): NativeMethod =>
  (call, _receiver, args) => {
    const { pattern, recursive } = searchOf(call, args);
    const directory = pathArgument(args[0] as Value);
    const list = (): string[] => entryPaths(call, directory, pattern, kind, recursive);
    return isDeferred
      ? fileSystemEnumerable(call, directory, libraryType(call, 'System.String'), list)
      : stringArray(call, list());
  };

/**
 * What an `Enumerate*` method returns, which lists the directory each time it is enumerated; a missing directory fails
 * at the call, as .NET opens it there. The first enumeration reads that open directory, so one removed since lists
 * nothing; a later enumeration opens it again, failing as the call would.
 */
export function fileSystemEnumerable(
  call: NativeCall,
  directory: string,
  elementType: Type,
  list: () => Value[]
): CsObject {
  list();
  const { files } = call.frame.runtime.io;
  let isOpen = true;
  return deferredSequence(call, elementType, 'System.IO.Enumeration.FileSystemEnumerable`1', () => {
    const isFirst = isOpen;
    isOpen = false;
    return isFirst && files.kindOf(directory) !== 'directory' ? [] : list();
  });
}

/**
 * The paths of a directory's entries of a kind, or of either kind, whose names match a search pattern; with
 * `recursive`, also those of its subdirectories, each directory's entries before its subdirectories' as .NET's
 * enumerator queues them.
 */
export function entryPaths(
  call: NativeCall,
  directory: string,
  pattern: Value | typeof ALL,
  kind?: 'file' | 'directory',
  recursive = false
): string[] {
  if (pattern === undefined) fail('System.ArgumentNullException', 'Value cannot be null.', 'searchPattern');
  const search = pattern === ALL ? '*' : valueText(pattern);
  if (!isPlainPattern(search)) unsupportedCall(call, `検索パターン '${search}'`);
  const paths: string[] = [];
  const pending = [directory];
  for (let current = pending.shift(); current !== undefined; current = pending.shift()) {
    const entries = directoryEntriesOf(call, current);
    for (const { name, path, found } of entries)
      if (matchesPattern(name, search) && (kind === undefined || found === kind)) paths.push(path);
    if (recursive) pending.push(...entries.filter((entry) => entry.found === 'directory').map((entry) => entry.path));
  }
  return paths;
}

/** The entries of one directory: each one's name, path, and kind. */
function directoryEntriesOf(
  call: NativeCall,
  parent: string
): { name: string; path: string; found: 'file' | 'directory' | undefined }[] {
  const files = call.frame.runtime.io.files;
  return withFiles(call, () => files.list(parent), 'directory').map((name) => {
    const path = parent.endsWith('/') ? `${parent}${name}` : `${parent}/${name}`;
    return { name, path, found: files.kindOf(path) };
  });
}

/**
 * A FileInfo or DirectoryInfo: the path as the program gave it, which `ToString` shows, its full path, and what it
 * last found there, which .NET reads on first use and after `Refresh` or an operation of its own that changes it.
 */
export interface FileSystemInfoState {
  readonly kind: 'file' | 'directory';
  originalPath: string;
  fullPath: string;
  /** What the path named when last read, `undefined` for nothing, or `'unread'` before the next read. */
  found: 'file' | 'directory' | undefined | 'unread';
  /** The length in bytes of the file found, when one was. */
  length?: number;
}

export function fileSystemInfo(call: NativeCall, kind: 'file' | 'directory', originalPath: string): CsObject {
  const info = new CsObject(libraryType(call, kind === 'file' ? 'System.IO.FileInfo' : 'System.IO.DirectoryInfo'), []);
  info.native = {
    kind,
    originalPath,
    fullPath: fullPathOf(originalPath),
    found: 'unread',
  } satisfies FileSystemInfoState;
  return info;
}

export function deleteDirectory(call: NativeCall, target: string, recursive: boolean): void {
  const files = call.frame.runtime.io.files;
  withFiles(call, () => (recursive ? removeTree(call, target) : files.remove(target, 'directory')), 'directory');
}

function removeTree(call: NativeCall, path: string): void {
  const files = call.frame.runtime.io.files;
  for (const name of files.list(path)) {
    const child = `${path}/${name}`;
    if (files.kindOf(child) === 'directory') removeTree(call, child);
    else files.remove(child, 'file');
  }
  files.remove(path, 'directory');
}

/** The working directory: the root of the run's file system. */
const currentDirectory = (): string => '/';

defineNatives({
  'System.IO.Directory.Exists': (call, _receiver, [path]) =>
    isString(path as Value) &&
    valueText(path as Value) !== '' &&
    call.frame.runtime.io.files.kindOf(valueText(path as Value)) === 'directory',
  'System.IO.Directory.CreateDirectory': (call, _receiver, [path]) => {
    const target = pathArgument(path as Value);
    withFiles(call, () => call.frame.runtime.io.files.createDirectory(target, true), 'directory');
    return fileSystemInfo(call, 'directory', target);
  },
  'System.IO.Directory.Delete(string)': (call, _receiver, [path]) => {
    deleteDirectory(call, pathArgument(path as Value), false);
  },
  'System.IO.Directory.Delete(string, bool)': (call, _receiver, [path, recursive]) => {
    deleteDirectory(call, pathArgument(path as Value), recursive as boolean);
  },
  'System.IO.Directory.GetFiles': directoryEntries('file'),
  'System.IO.Directory.GetDirectories': directoryEntries('directory'),
  'System.IO.Directory.GetFileSystemEntries': directoryEntries(),
  'System.IO.Directory.EnumerateFiles': directoryEntries('file', true),
  'System.IO.Directory.EnumerateDirectories': directoryEntries('directory', true),
  'System.IO.Directory.EnumerateFileSystemEntries': directoryEntries(undefined, true),
  'System.IO.Directory.GetCurrentDirectory': currentDirectory,
  'System.Environment.get_CurrentDirectory': currentDirectory,
  // The program runs in the root of its own file system, which it cannot leave.
  'System.Environment.set_CurrentDirectory': (call) => unsupportedCall(call, 'Environment.CurrentDirectory の変更'),
});

// ---- Exceptions ----

defineNatives({
  'System.IO.FileNotFoundException.get_FileName': (_call, receiver) =>
    ((receiver as CsObject).native as ExceptionState).fileName,
  'System.IO.FileNotFoundException.ToString': (call, receiver) =>
    exceptionText(evaluatorOf(call), receiver as CsObject),
});
