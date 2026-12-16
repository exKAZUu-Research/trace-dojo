import {
  type FileHandle,
  FileSystemError,
  type FileSystemErrorCode,
  parentOf,
  UTF8_ENCODER,
  type VirtualFileSystem,
} from '../../interpreter/programIo';
import type { Runtime } from '../runtime';
import { coreTypes, interfaceType } from '../types';
import { type DartObject, DartPackedList, type NativeState, type Value } from '../values';
import { readWriteBuffer, STRICT_UTF8 } from './nativeConvert';
import { define, intArg, newList, stringArg, throwUnavailable } from './nativeSupport';

/**
 * The OS error the VM reports with each failure, as macOS words and numbers it; Linux numbers ENOTEMPTY 39 instead.
 */
const OS_ERRORS: Record<FileSystemErrorCode, [string, bigint]> = {
  ENOENT: ['No such file or directory', 2n],
  EEXIST: ['File exists', 17n],
  ENOTDIR: ['Not a directory', 20n],
  EISDIR: ['Is a directory', 21n],
  EINVAL: ['Invalid argument', 22n],
  ENOTEMPTY: ['Directory not empty', 66n],
};

/**
 * Rejects a path one of whose ancestors is a file: the OS fails it at the first such ancestor, which the shared file
 * system, resolving the whole path at once, does not name.
 */
function rejectFileAncestor(runtime: Runtime, path: string): void {
  const ends = [...path.replace(/\/+$/u, '').matchAll(/\/+/gu)]
    .map((match) => match.index)
    .filter((index) => index > 0);
  if (ends.some((end) => filesOf(runtime).kindOf(path.slice(0, end)) === 'file')) {
    throwUnavailable(runtime, '途中にファイルがあるパスでのファイル操作の失敗');
  }
}

/**
 * Runs a file system operation, turning its failure into the exception dart:io throws, with the path shown: the
 * error code gives the OS error and the exception's class. A failure at a path written as a directory (`a.txt/`) or
 * under a file is rejected, as the OS decides its error from what the shared file system does not tell.
 */
function withFileErrors<T>(runtime: Runtime, failure: string, run: () => T, shownPath?: string): T {
  try {
    return run();
  } catch (error) {
    if (!(error instanceof FileSystemError)) throw error;
    const { code: reported, path: errorPath } = error;
    if (/[^/]\/+$/u.test(errorPath)) throwUnavailable(runtime, '末尾が区切り文字のパスでのファイル操作の失敗');
    rejectFileAncestor(runtime, errorPath);
    const [message, errno] = OS_ERRORS[reported];
    const osError = runtime.links.construct(runtime, 'OSError', '', [message, errno]);
    const path = shownPath ?? errorPath;
    if (reported === 'ENOENT') runtime.throwError('PathNotFoundException', '', [path, osError, failure]);
    if (reported === 'EEXIST') runtime.throwError('PathExistsException', '', [path, osError, failure]);
    return runtime.throwError('FileSystemException', '', [failure, path, osError]);
  }
}

/** The diagnostic of a change or a listing at a standard stream's path, which the host decides the result of. */
const STREAM_PATH_CHANGE = '標準入出力のパスの作成・一覧・名前の変更・コピー・削除';

/** The file system operations that change or list a path, which a standard stream's path, a pipe, has none of. */
const PATH_CHANGES = new Set<PropertyKey>(['createDirectory', 'list', 'rename', 'remove']);

/**
 * The run's file system as Dart's natives use it: an empty path names nothing, as the OS's calls fail it with ENOENT,
 * where the shared file system reads it as the working directory; only a listing reads it as the working directory,
 * as the VM's does. A change or a listing at a standard stream's path is unavailable, at this one entry of every
 * native's change, since the host decides how the OS fails it.
 */
function filesOf(runtime: Runtime): VirtualFileSystem {
  const { files } = runtime.io;
  return new Proxy(files, {
    get(target, key, receiver) {
      const member = Reflect.get(target, key, receiver) as unknown;
      if (typeof member !== 'function') return member;
      return (...args: unknown[]) => {
        if (key !== 'list' && args.some((arg) => arg === '')) {
          if (key === 'kindOf') return;
          throw new FileSystemError('ENOENT', '');
        }
        if (PATH_CHANGES.has(key) && args.some((arg) => typeof arg === 'string' && isStreamPath(target, arg))) {
          throwUnavailable(runtime, STREAM_PATH_CHANGE);
        }
        return (member as (...values: unknown[]) => unknown).apply(target, args);
      };
    },
  });
}

/** Whether a path names a standard stream; a path whose resolution fails names none. */
function isStreamPath(files: VirtualFileSystem, path: string): boolean {
  try {
    return files.resolveStreamPath(path) !== undefined;
  } catch (error) {
    if (error instanceof FileSystemError) return false;
    throw error;
  }
}

/**
 * What Dart's standard input has of its own, the one place it is kept: whether its stream has a listener, and the
 * UTF-8 bytes of the character `readByteSync` has read part of the encoding of. Whether the stream has read the
 * input to its end, after which the VM's descriptor is closed, is the shared StandardInput's isClosed.
 */
interface StdinState {
  isListened: boolean;
  pendingBytes: number[];
}

const stdinStates = new WeakMap<Runtime, StdinState>();

function stdinStateOf(runtime: Runtime): StdinState {
  let state = stdinStates.get(runtime);
  if (!state) {
    state = { isListened: false, pendingBytes: [] };
    stdinStates.set(runtime, state);
  }
  return state;
}

function readOpenStdin(runtime: Runtime): StdinState {
  const state = stdinStateOf(runtime);
  if (!runtime.io.stdin.isClosed) return state;
  const osError = runtime.links.construct(runtime, 'OSError', '', ['Bad file descriptor', 9n]);
  return runtime.throwError('StdinException', '', ['Error reading byte from stdin', osError]);
}

define('Stdin._listen', (runtime) => {
  const state = stdinStateOf(runtime);
  if (state.isListened) runtime.throwError('StateError', '', ['Stream has already been listened to.']);
  state.isListened = true;
  return;
});

define('Stdin._readLine', (runtime, _self, [retainNewlines]) => {
  const state = readOpenStdin(runtime);
  const { reader } = runtime.io.stdin;
  const pending = state.pendingBytes;
  if (pending.length === 0 && reader.isAtEnd) return;
  state.pendingBytes = [];
  let line = '';
  for (let character = reader.read(); character !== undefined; character = reader.read()) {
    if (character === '\n') {
      if (retainNewlines === true) line += '\n';
      else if (line.endsWith('\r')) line = line.slice(0, -1);
      break;
    }
    line += character;
  }
  // The codec needs the original continuation bytes when a byte read stopped inside a UTF-8 character.
  if (pending.length > 0) {
    const bytes = encodeStdinBytes(line, pending);
    return newList(runtime, interfaceType(coreTypes.int), Array.from(bytes, BigInt));
  }
  return withoutBom(line);
});

/** A line as the VM's `readLineSync` decodes its bytes, with UTF-8, which drops one byte order mark at the start. */
function withoutBom(line: string): string {
  return line.startsWith('\uFEFF') ? line.slice(1) : line;
}

define('Stdin._readByte', (runtime) => {
  const state = readOpenStdin(runtime);
  if (state.pendingBytes.length === 0) {
    const { reader } = runtime.io.stdin;
    let character = reader.read();
    if (character === undefined) return -1n;
    if (/[\uD800-\uDBFF]/u.test(character) && !reader.isAtEnd) character += reader.read() ?? '';
    state.pendingBytes = [...UTF8_ENCODER.encode(character)];
  }
  return BigInt(state.pendingBytes.shift() as number);
});

define('Stdin._readRest', (runtime) => {
  runtime.io.stdin.isClosed = true;
  return packedBytes(runtime, remainingStdinBytes(runtime, true));
});

define('_sleep', (runtime, _self, [milliseconds]) => {
  runtime.events.advance(Number(intArg(runtime, milliseconds, 'milliseconds')));
  return;
});

/**
 * What a path names, by the codes dart:io's FileSystemEntity reads: a file (0), a directory (1), nothing (2), or a
 * standard stream (3), which the shared file system resolves for every language and the VM finds as a pipe, as the
 * run's streams are.
 */
define('FileSystemEntity._kindOf', (runtime, _self, [path]) => {
  const filePath = stringArg(runtime, path, 'path');
  if (filePath !== '' && isStreamPath(runtime.io.files, filePath)) return 3n;
  const kind = filesOf(runtime).kindOf(filePath);
  return kind === 'file' ? 0n : kind === 'directory' ? 1n : 2n;
});

define('FileSystemEntity._isSameFile', (runtime, _self, [path1, path2]) =>
  filesOf(runtime).isSameFile(stringArg(runtime, path1, 'path1'), stringArg(runtime, path2, 'path2'))
);

define('_File._read', (runtime, _self, [path, failure]) => readFileAt(runtime, path, failure, 'text'));
define('_File._readBytes', (runtime, _self, [path, failure]) => readFileAt(runtime, path, failure, 'bytes'));
define('_File._length', (runtime, _self, [path, failure]) => readFileAt(runtime, path, failure, 'length'));

/**
 * A file's text, where a path the shared file system resolves to standard input (`/dev/stdin`, `/dev/fd/0`) gives
 * it, as ProgramIO's readers of every language do: what remains of it for a read, which consumes it, and for a length
 * or an open, which do not, as the VM answers for standard input that a pipe gives.
 */
function readFileAt(runtime: Runtime, path: Value, failure: Value, form: 'text' | 'bytes' | 'length'): Value {
  const filePath = stringArg(runtime, path, 'path');
  const stream = withFileErrors(runtime, failure as string, () => filesOf(runtime).resolveStreamPath(filePath));
  if (stream === 'stdin') {
    const hasContinuationBytes = stdinStateOf(runtime).pendingBytes.length > 0;
    const bytes = remainingStdinBytes(runtime, form !== 'length');
    if (form === 'text' && !hasContinuationBytes) return STRICT_UTF8.decode(bytes);
    return form === 'length' ? BigInt(bytes.length) : packedBytes(runtime, bytes);
  }
  if (form === 'length') {
    return BigInt(withFileErrors(runtime, failure as string, () => filesOf(runtime).byteLengthOf(filePath)));
  }
  const bytes = withFileErrors(runtime, failure as string, () => filesOf(runtime).readBytes(filePath));
  if (form === 'text') {
    try {
      return STRICT_UTF8.decode(bytes);
    } catch (error) {
      if (error instanceof TypeError) return packedBytes(runtime, bytes);
      throw error;
    }
  }
  runtime.spendString(bytes.length);
  return packedBytes(runtime, bytes);
}

function remainingStdinBytes(runtime: Runtime, consume: boolean): Uint8Array {
  const state = stdinStateOf(runtime);
  const { reader } = runtime.io.stdin;
  const text = consume ? reader.readRest() : reader.text.slice(reader.position);
  runtime.spendString(text.length);
  const pending = state.pendingBytes;
  if (consume) state.pendingBytes = [];
  return encodeStdinBytes(text, pending);
}

function encodeStdinBytes(text: string, pending: readonly number[]): Uint8Array {
  const remaining = UTF8_ENCODER.encode(text);
  if (pending.length === 0) return remaining;
  const bytes = new Uint8Array(pending.length + remaining.length);
  bytes.set(pending);
  bytes.set(remaining, pending.length);
  return bytes;
}

function packedBytes(runtime: Runtime, bytes: Uint8Array): Value {
  runtime.allocate(bytes.length + 1);
  return new DartPackedList(runtime.links.classNamed('_Uint8List'), bytes);
}

interface FileByteReader extends NativeState {
  read(position: number, count: number): Uint8Array;
}

define('_FileByteReader._open', (runtime, self, [path, start]) => {
  const filePath = stringArg(runtime, path, 'path');
  const read = withFileErrors(runtime, 'Cannot open file', () => {
    const files = filesOf(runtime);
    if (files.resolveStreamPath(filePath) !== 'stdin') return files.openForReadingBytes(filePath);
    if (start !== 0n) throwUnavailable(runtime, '標準入力のファイルストリームでの開始位置の指定');
    return (_position: number, count: number) => readStdinBlock(runtime, count);
  });
  const reader: FileByteReader = { read, values: () => [] };
  (self as DartObject).native = reader;
  return;
});

define('_FileByteReader.read', (runtime, self, [position, count]) => {
  const reader = (self as DartObject).native as FileByteReader;
  return packedBytes(runtime, reader.read(Number(position), Number(count)));
});

function readStdinBlock(runtime: Runtime, count: number): Uint8Array {
  const state = stdinStateOf(runtime);
  const { reader } = runtime.io.stdin;
  const pendingLength = Math.min(count, state.pendingBytes.length);
  const bytes = new Uint8Array(count);
  bytes.set(state.pendingBytes.splice(0, pendingLength));
  if (pendingLength === count || reader.isAtEnd) return bytes.subarray(0, pendingLength);

  const text = reader.text.slice(reader.position, reader.position + count - pendingLength + 1);
  const { read, written } = UTF8_ENCODER.encodeInto(text, bytes.subarray(pendingLength));
  runtime.spendString(read);
  reader.position += read;
  const filled = pendingLength + written;
  if (filled === count || reader.isAtEnd) return bytes.subarray(0, filled);

  const position = reader.position;
  const units = (reader.text.codePointAt(position) ?? 0) > 0xff_ff ? 2 : 1;
  const next = UTF8_ENCODER.encode(reader.text.slice(position, position + units));
  const capacity = count - filled;
  bytes.set(next.subarray(0, capacity), filled);
  state.pendingBytes = [...next.subarray(capacity)];
  reader.position += units;
  return bytes;
}

define('_File._write', (runtime, _self, [path, contents, append, failure, shownPath]) => {
  const filePath = stringArg(runtime, path, 'path');
  withFileErrors(
    runtime,
    failure as string,
    () => {
      const files = filesForWriting(runtime, filePath);
      files
        .open(filePath, { create: 'always', truncate: append !== true, append: append === true })
        .writeBytes(UTF8_ENCODER.encode((contents as string).toWellFormed()));
    },
    shownPath as string | undefined
  );
  return;
});

define('_File._writeBytes', (runtime, _self, [path, bytes, append, failure, shownPath]) => {
  const filePath = stringArg(runtime, path, 'path');
  const data = readWriteBuffer(runtime, bytes);
  withFileErrors(
    runtime,
    failure as string,
    () => {
      const files = filesForWriting(runtime, filePath);
      files.open(filePath, { create: 'always', truncate: append !== true, append: append === true }).writeBytes(data);
    },
    shownPath as string | undefined
  );
  return;
});

define('_File._copy', (runtime, _self, [from, to, failure]) => {
  const sourcePath = stringArg(runtime, from, 'path');
  const targetPath = stringArg(runtime, to, 'newPath');
  withFileErrors(
    runtime,
    failure as string,
    () => {
      const bytes = filesOf(runtime).readBytes(sourcePath);
      filesForWriting(runtime, targetPath)
        .open(targetPath, { create: 'always', truncate: true, append: false })
        .writeBytes(bytes);
    },
    sourcePath
  );
  return;
});

/** The open file an `_OpenedFile` writes to. */
class SinkFile implements NativeState {
  [key: string]: unknown;

  constructor(readonly handle: FileHandle) {}

  *values(): Iterable<Value> {
    // A file holds no values.
  }
}

define('_OpenedFile._open', (runtime, self, [path, appends]) => {
  const text = stringArg(runtime, path, 'path');
  const handle = withFileErrors(runtime, 'Cannot open file', () =>
    filesForWriting(runtime, text).open(text, { create: 'always', truncate: appends !== true, append: false })
  );
  if (appends === true) handle.seekBytesToEnd();
  (self as DartObject).native = new SinkFile(handle);
  return;
});

function filesForWriting(runtime: Runtime, path: string): VirtualFileSystem {
  const files = filesOf(runtime);
  if (files.resolveStreamPath(path) !== undefined) {
    throwUnavailable(runtime, '標準入出力のパスを指定したファイルへの書き込み');
  }
  return files;
}

define('_OpenedFile._writeOpened', (_runtime, self, [contents]) => {
  const file = (self as DartObject).native as SinkFile;
  file.handle.writeBytes(UTF8_ENCODER.encode(contents as string));
  return;
});

define('_OpenedFile._writeOpenedBytes', (runtime, self, [bytes]) => {
  const file = (self as DartObject).native as SinkFile;
  file.handle.writeBytes(readWriteBuffer(runtime, bytes));
  return;
});

define('_File._create', (runtime, _self, [path, recursive, exclusive]) => {
  const files = filesOf(runtime);
  const text = stringArg(runtime, path, 'path');
  if (recursive === true) {
    rejectFileAncestor(runtime, text);
    withFileErrors(runtime, 'Creation failed', () => files.createDirectory(parentOf(text), true));
  }
  withFileErrors(runtime, 'Cannot create file', () =>
    files.open(text, { create: exclusive === true ? 'exclusive' : 'always', truncate: false, append: true })
  );
  return;
});

define('_Directory._createDirectory', (runtime, _self, [path, recursive]) => {
  const files = filesOf(runtime);
  const text = stringArg(runtime, path, 'path');
  withFileErrors(runtime, 'Creation failed', () => {
    const kind = files.kindOf(text);
    if (kind === 'directory') return;
    if (kind === 'file') throw new FileSystemError('ENOTDIR', text);
    files.createDirectory(text, recursive === true);
  });
  return;
});

define('_Directory._list', (runtime, _self, [path, recursive]) => {
  const files = filesOf(runtime);
  const text = stringArg(runtime, path, 'path');
  const entries: string[] = [];
  // The VM lists a directory depth first, each subdirectory's entries right after it.
  const visit = (directory: string, prefix: string): void => {
    for (const name of files.list(directory)) {
      const child = `${directory.endsWith('/') ? directory : `${directory}/`}${name}`;
      const isDirectory = files.kindOf(child) === 'directory';
      entries.push(`${isDirectory ? 'd' : 'f'}:${prefix}${name}`);
      if (isDirectory && recursive === true) visit(child, `${prefix}${name}/`);
    }
  };
  withFileErrors(runtime, 'Directory listing failed', () => visit(text, ''), text.endsWith('/') ? text : `${text}/`);
  return runtime.links.newList(runtime, interfaceType(coreTypes.string), entries, true);
});

define('_rename', (runtime, _self, [from, to, failure]) => {
  const source = stringArg(runtime, from, 'path');
  withFileErrors(
    runtime,
    failure as string,
    () => filesOf(runtime).rename(source, stringArg(runtime, to, 'newPath')),
    source
  );
  return;
});

define('_delete', (runtime, _self, [path, isDirectory, recursive, failure]) => {
  const files = filesOf(runtime);
  const text = stringArg(runtime, path, 'path');
  const removeTree = (target: string): void => {
    if (files.kindOf(target) === 'directory') {
      for (const name of files.list(target)) removeTree(`${target.endsWith('/') ? target : `${target}/`}${name}`);
    }
    files.remove(target);
  };
  withFileErrors(
    runtime,
    failure as string,
    () => {
      if (recursive === true) removeTree(text);
      else files.remove(text, isDirectory === true ? 'directory' : 'file');
    },
    text
  );
  return;
});
