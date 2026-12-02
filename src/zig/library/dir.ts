import { type DirectoryHandle, FileSystemError, UTF8_ENCODER } from '../../interpreter/programIo';
import { PANIC, panic } from '../arith';
import type { Frame } from '../runtime';
import { known, type NativeCall, runtime, type SemaApi, type TExpr } from '../semaBase';
import {
  BOOL,
  CONST_U8_SLICE,
  type EnumType,
  type ErrorSetType,
  errorUnionOf,
  fnType,
  nativeErrorSetOf,
  optionalOf,
  pointerTo,
  type StructField,
  type StructType,
  type Type,
  typeName,
  U32,
  U64,
  VOID,
} from '../types';
import { UnavailableOperation } from '../unavailable';
import { ErrorValue, type NativeHandle, NULL, type Pointer, Slice, type Value, ZArray, ZStruct } from '../values';
import { allocatorArg } from './common';
import { attempt, IO_TYPE, LIMIT, limitOf, ownBytes, receiverMethod, SLICE, UNLIMITED } from './files';
import { nativeEnum } from './heap';
import {
  DIR_ACCESS_ERROR,
  DIR_CREATE_ERROR,
  DIR_CREATE_PATH_ERROR,
  DIR_DELETE_ERROR,
  DIR_DELETE_FILE_ERROR,
  DIR_OPEN_ERROR,
  DIR_READ_FILE_ALLOC_ERROR,
  DIR_READ_FILE_ERROR,
  DIR_RENAME_ERROR,
  DIR_STAT_FILE_ERROR,
  FILE_OPEN_ERROR,
  mergeFileSystemErrors,
} from './ioErrors';
import {
  addMembers,
  compileArgs,
  expectArgs,
  fnMember,
  handle,
  type Member,
  nativeStruct,
  receiverAddress,
  typeMember,
} from './native';

/** `std.Io.Dir` and the types of `std.Io.File` it returns, over the run's virtual file system. */

// std.Io.File types ----------------------------------------------------------------------------------------------------

export const FILE_KIND: EnumType = nativeEnum('Io.File.Kind', [
  'block_device',
  'character_device',
  'directory',
  'named_pipe',
  'sym_link',
  'file',
  'unix_domain_socket',
  'whiteout',
  'door',
  'event_port',
  'unknown',
]);

export const FILE_STAT: StructType = nativeStruct(
  'Io.File.Stat',
  {},
  [
    { name: 'size', type: U64, hasDefault: false },
    { name: 'kind', type: FILE_KIND, hasDefault: false },
  ],
  // The run's files have no inodes, permissions, or timestamps of their own.
  { kind: 'fileStat', args: [] }
);

function kindValue(name: 'directory' | 'file' | 'unknown'): bigint {
  return (FILE_KIND.fields?.find((field) => field.name === name) as { value: bigint }).value;
}

// std.Io.Dir ----------------------------------------------------------------------------------------------------------

/** `std.Io.Dir`, whose value holds the path of the directory it names. */
export const DIR: StructType = nativeStruct('Io.Dir', {}, [], { kind: 'dir', args: [], storageSlots: 1, byteSize: 4 });

const DIR_ENTRY = nativeStruct(
  'Io.Dir.Entry',
  {},
  [
    { name: 'name', type: CONST_U8_SLICE, hasDefault: false },
    { name: 'kind', type: FILE_KIND, hasDefault: false },
  ],
  { kind: 'dirEntry', args: [], storageSlots: 0, byteSize: 32 }
);
const DIR_ITERATOR = nativeStruct('Io.Dir.Iterator', {}, [], {
  kind: 'dirIterator',
  args: [],
  storageSlots: 3,
  byteSize: 2088,
});
const ITERATOR_ERROR = nativeErrorSetOf([
  'Canceled',
  'SystemResources',
  'AccessDenied',
  'Unexpected',
  'PermissionDenied',
]);
const ACCESS_OPTIONS: StructType = {
  ...optionsStruct('Io.Dir.AccessOptions', [
    { name: 'follow_symlinks', type: BOOL, hasDefault: true, defaultValue: true },
    { name: 'read', type: BOOL, hasDefault: true, defaultValue: false },
    { name: 'write', type: BOOL, hasDefault: true, defaultValue: false },
    { name: 'execute', type: BOOL, hasDefault: true, defaultValue: false },
  ]),
  layout: 'packed',
};
const OPEN_DIR_OPTIONS = optionsStruct('Io.Dir.OpenOptions', [
  { name: 'access_sub_paths', type: BOOL, hasDefault: true, defaultValue: true },
  { name: 'iterate', type: BOOL, hasDefault: true, defaultValue: false },
  { name: 'follow_symlinks', type: BOOL, hasDefault: true, defaultValue: true },
]);

interface DirState {
  directory?: DirectoryHandle;
  access?: boolean;
  iterate?: boolean;
}

const OPEN_MODE: EnumType = nativeEnum('Io.Dir.OpenFileOptions.Mode', ['read_only', 'write_only', 'read_write']);

const OPEN_FILE_OPTIONS: StructType = optionsStruct('Io.Dir.OpenFileOptions', [
  { name: 'mode', type: OPEN_MODE, hasDefault: true, defaultValue: 0n },
  { name: 'allow_directory', type: BOOL, hasDefault: true, defaultValue: true },
]);
addMembers(OPEN_FILE_OPTIONS, { Mode: typeMember(() => OPEN_MODE) });

const CREATE_FILE_OPTIONS: StructType = optionsStruct('Io.Dir.CreateFileOptions', [
  { name: 'read', type: BOOL, hasDefault: true, defaultValue: false },
  { name: 'truncate', type: BOOL, hasDefault: true, defaultValue: true },
  { name: 'exclusive', type: BOOL, hasDefault: true, defaultValue: false },
]);

const WRITE_FILE_OPTIONS: StructType = optionsStruct('Io.Dir.WriteFileOptions', [
  { name: 'sub_path', type: CONST_U8_SLICE, hasDefault: false },
  { name: 'data', type: CONST_U8_SLICE, hasDefault: false },
  { name: 'flags', type: CREATE_FILE_OPTIONS, hasDefault: true, defaultValue: new ZStruct([false, true, false]) },
]);

const STAT_FILE_OPTIONS: StructType = optionsStruct('Io.Dir.StatFileOptions', [
  { name: 'follow_symlinks', type: BOOL, hasDefault: true, defaultValue: true },
]);

/** `std.Io.Dir.Permissions`, the mode of a new file or directory, as POSIX systems number it. */
const PERMISSIONS: EnumType = {
  kind: 'enum',
  namespace: { name: 'Io.Dir.Permissions', decls: new Map() },
  tagType: U32,
  fields: [
    { name: 'default_file', value: 0o666n },
    { name: 'default_dir', value: 0o777n },
  ],
  exhaustive: false,
};
addMembers(PERMISSIONS, { executable_file: () => ({ type: PERMISSIONS, value: 0o777n }) });

function optionsStruct(name: string, fields: StructField[]): StructType {
  return nativeStruct(name, {}, fields);
}

function dirPath(value: Value): string {
  const { directory, access } = dirState(value);
  if (access === false) panic(PANIC.unreachable);
  return directory?.path() ?? '.';
}

/**
 * Zig's `access` and `rename` leave a closed descriptor's EBADF to `posix.unexpectedErrno`, which reports it and returns
 * `error.Unexpected`, where the other operations panic.
 */
function closedDirUnexpected(frame: Frame, ...dirs: Value[]): ErrorValue | undefined {
  if (!dirs.some((dir) => ((dir as NativeHandle).state as DirState).directory?.isClosed)) return undefined;
  frame.runtime.writeOutput(2, [...UTF8_ENCODER.encode('unexpected errno: 9\n')]);
  return ErrorValue.of('Unexpected');
}

function dirState(value: Value): DirState {
  const state = (value as NativeHandle).state as DirState;
  if (state.directory?.isClosed) panic('programmer bug caused syscall error: BADF');
  return state;
}

const PATH_DECODER = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function pathText(value: Value, frame: Frame): string {
  const bytes = (value as Slice).readBytes((cost) => frame.runtime.spend(cost));
  try {
    return PATH_DECODER.decode(bytes);
  } catch {
    throw new UnavailableOperation('io:nonUtf8Path');
  }
}

function joined(directory: string, path: string, emptyPathIsInvalid = false): string {
  if (path.includes('\0')) throw new FileSystemError('EINVAL', path);
  if (path.length === 0) throw new FileSystemError(emptyPathIsInvalid ? 'EINVAL' : 'ENOENT', path);
  return path.startsWith('/') || directory === '.' ? path : `${directory}/${path}`;
}

/** A method of `std.Io.Dir`, whose receiver is the directory; `io` is the first argument where Zig's takes it. */
function dirMethod(
  name: string,
  params: readonly Type[],
  result: Type,
  run: (frame: Frame, directory: string, values: Value[]) => Value,
  /** The other directories of an operation that reports a closed directory as `error.Unexpected`. */
  otherDirs?: (values: Value[]) => Value[]
): () => Member {
  return receiverMethod(
    `Dir.${name}`,
    DIR,
    dirReceiver,
    params,
    result,
    (frame, directory, values) =>
      (otherDirs ? closedDirUnexpected(frame, directory, ...otherDirs(values)) : undefined) ??
      run(frame, dirPath(directory), values)
  );
}

function dirReceiver(sema: SemaApi, call: NativeCall): TExpr {
  const receiver = call.receiver;
  if (receiver?.type === DIR) return receiver;
  if (receiver?.type.kind === 'pointer' && receiver.type.child === DIR) {
    const evaluate = receiver.eval;
    return runtime(DIR, (frame) => (evaluate(frame) as Pointer).load(), receiver.span);
  }
  return sema.error(call.span, `${typeName(DIR)} の値に対して呼び出してください。`);
}

/**
 * Opens a file for `std.Io.File`: to read when `mode` is 0, to write when 1, and both when 2, creating it with
 * `create`, as `openFile` and `createFile` do. A directory opens for reading, as Zig's open allows by default, and
 * its first read fails.
 */
function openPath(
  frame: Frame,
  target: string,
  mode: number,
  flags: { create: boolean; truncate: boolean; exclusive: boolean; allowDirectory?: boolean }
): Value {
  const create = flags.create ? (flags.exclusive ? 'exclusive' : 'always') : 'never';
  const { io } = frame.runtime;
  const stream = io.files.resolveStreamPath(target);
  if (stream) {
    if (create === 'exclusive') return ErrorValue.of('PathAlreadyExists');
    if ((stream === 'stdin' && mode === 1) || (stream !== 'stdin' && mode === 0)) return ErrorValue.of('AccessDenied');
    return handle('file', { fd: frame.runtime.aliasStandardDescriptor(stream) });
  }
  const opened = io.files.openHandle(target, {
    read: mode !== 1,
    write: mode === 0 ? undefined : { create, truncate: flags.create && flags.truncate, append: false },
    allowDirectory: flags.allowDirectory,
  });
  return handle('file', { fd: frame.runtime.registerDescriptor(opened) });
}

/** Adds the `std.Io.Dir` members, which need the `std.Io` and `std.Io.File` types that std.ts declares. */
// code-gauge-allow functionNcss -- The directory interface declares one entry per supported operation with its own signature.
export function addDirMembers(io: Type, file: StructType, fileWriteError: ErrorSetType): void {
  const openError = errorUnionOf(FILE_OPEN_ERROR, file);
  const writeFileError = mergeFileSystemErrors(FILE_OPEN_ERROR, fileWriteError);
  addMembers(DIR, {
    OpenFileOptions: typeMember(() => OPEN_FILE_OPTIONS),
    CreateFileOptions: typeMember(() => CREATE_FILE_OPTIONS),
    WriteFileOptions: typeMember(() => WRITE_FILE_OPTIONS),
    Permissions: typeMember(() => PERMISSIONS),
    WriteFileError: typeMember(() => writeFileError),
    ReadFileError: typeMember(() => DIR_READ_FILE_ERROR),
    ReadFileAllocError: typeMember(() => DIR_READ_FILE_ALLOC_ERROR),
    DeleteFileError: typeMember(() => DIR_DELETE_FILE_ERROR),
    DeleteDirError: typeMember(() => DIR_DELETE_ERROR),
    CreateDirError: typeMember(() => DIR_CREATE_ERROR),
    CreateDirPathError: typeMember(() => DIR_CREATE_PATH_ERROR),
    StatFileError: typeMember(() => DIR_STAT_FILE_ERROR),
    cwd: fnMember(
      'std.Io.Dir.cwd',
      (sema, call) => {
        expectArgs(sema, call, 0, 'std.Io.Dir.cwd');
        return known(DIR, handle('dir', {}), call.span);
      },
      () => ({ type: fnType([], DIR) })
    ),
    close: receiverMethod('Dir.close', DIR, dirReceiver, [io], VOID, (_frame, receiver) => {
      const { directory } = (receiver as NativeHandle).state as DirState;
      if (!directory || directory.isClosed) panic(PANIC.unreachable);
      directory.isClosed = true;
      return;
    }),
    openFile: dirMethod(
      'openFile',
      [io, CONST_U8_SLICE, OPEN_FILE_OPTIONS],
      openError,
      (frame, dir, [, path, options]) => {
        const [mode, allowDirectory] = (options as ZStruct).slots as [bigint, boolean];
        return openPath(frame, joined(dir, pathText(path, frame)), Number(mode), {
          create: false,
          truncate: false,
          exclusive: false,
          allowDirectory,
        });
      }
    ),
    createFile: dirMethod(
      'createFile',
      [io, CONST_U8_SLICE, CREATE_FILE_OPTIONS],
      openError,
      (frame, dir, [, path, flags]) => createFile(frame, joined(dir, pathText(path, frame)), flags as ZStruct)
    ),
    writeFile: dirMethod(
      'writeFile',
      [io, WRITE_FILE_OPTIONS],
      errorUnionOf(writeFileError, VOID),
      (frame, dir, [, options]) => {
        const [path, data, flags] = (options as ZStruct).slots;
        const opened = createFile(frame, joined(dir, pathText(path, frame)), flags as ZStruct);
        if (opened instanceof ErrorValue) return opened;
        const descriptor = (opened as NativeHandle).state.fd as number;
        try {
          const bytes = (data as Slice).readBytes((cost) => frame.runtime.spend(cost));
          frame.runtime.writeOutput(descriptor, [...bytes]);
        } finally {
          frame.runtime.closeDescriptor(descriptor);
        }
        return;
      }
    ),
    readFileAlloc: fnMember('Dir.readFileAlloc', (sema, call) => readFileAlloc(sema, call)),
    readFile: dirMethod(
      'readFile',
      [io, CONST_U8_SLICE, SLICE],
      errorUnionOf(DIR_READ_FILE_ERROR, SLICE),
      (frame, dir, [, path, buffer]) => {
        const destination = buffer as Slice;
        const bytes = wholeFileBytes(frame, joined(dir, pathText(path, frame)), destination.length);
        if (bytes instanceof ErrorValue) return bytes;
        frame.runtime.spend(bytes.length);
        for (const [index, byte] of bytes.entries()) destination.set(index, BigInt(byte));
        return new Slice(destination.target, destination.start, bytes.length);
      }
    ),
    deleteFile: dirMethod(
      'deleteFile',
      [io, CONST_U8_SLICE],
      errorUnionOf(DIR_DELETE_FILE_ERROR, VOID),
      (frame, dir, [, path]) => {
        frame.runtime.io.files.remove(joined(dir, pathText(path, frame)), 'file');
        return;
      }
    ),
    deleteDir: dirMethod(
      'deleteDir',
      [io, CONST_U8_SLICE],
      errorUnionOf(DIR_DELETE_ERROR, VOID),
      (frame, dir, [, path]) => {
        frame.runtime.io.files.remove(joined(dir, pathText(path, frame)), 'directory');
        return;
      }
    ),
    createDir: dirMethod(
      'createDir',
      [io, CONST_U8_SLICE, PERMISSIONS],
      errorUnionOf(DIR_CREATE_ERROR, VOID),
      (frame, dir, [, path]) => makeDirectory(frame, joined(dir, pathText(path, frame)), false)
    ),
    createDirPath: dirMethod(
      'createDirPath',
      [io, CONST_U8_SLICE],
      errorUnionOf(DIR_CREATE_PATH_ERROR, VOID),
      (frame, dir, [, path]) => makeDirectory(frame, joined(dir, pathText(path, frame), true), true)
    ),
    StatFileOptions: typeMember(() => STAT_FILE_OPTIONS),
    statFile: dirMethod(
      'statFile',
      [io, CONST_U8_SLICE, STAT_FILE_OPTIONS],
      errorUnionOf(DIR_STAT_FILE_ERROR, FILE_STAT),
      (frame, dir, [, path]) => {
        const target = joined(dir, pathText(path, frame));
        const stat = frame.runtime.io.files.stat(target);
        if (!stat) return ErrorValue.of('FileNotFound');
        return new ZStruct([BigInt(stat.byteLength), kindValue(stat.kind)]);
      }
    ),
  });
  addDirectoryTraversal(io);
}

function addDirectoryTraversal(io: Type): void {
  addMembers(DIR, {
    AccessOptions: typeMember(() => ACCESS_OPTIONS),
    AccessError: typeMember(() => DIR_ACCESS_ERROR),
    OpenOptions: typeMember(() => OPEN_DIR_OPTIONS),
    OpenError: typeMember(() => DIR_OPEN_ERROR),
    RenameError: typeMember(() => DIR_RENAME_ERROR),
    Entry: typeMember(() => DIR_ENTRY),
    Iterator: typeMember(() => DIR_ITERATOR),
    access: dirMethod(
      'access',
      [io, CONST_U8_SLICE, ACCESS_OPTIONS],
      errorUnionOf(DIR_ACCESS_ERROR, VOID),
      (frame, dir, [, path, flags]) => {
        const kind = frame.runtime.io.files.kindOf(joined(dir, pathText(path, frame)));
        if (!kind) return ErrorValue.of('FileNotFound');
        if (kind === 'file' && (flags as ZStruct).slots[3] === true) return ErrorValue.of('AccessDenied');
        return;
      },
      () => []
    ),
    rename: dirMethod(
      'rename',
      [CONST_U8_SLICE, DIR, CONST_U8_SLICE, io],
      errorUnionOf(DIR_RENAME_ERROR, VOID),
      (frame, dir, [oldPath, newDir, newPath]) => {
        frame.runtime.io.files.rename(
          joined(dir, pathText(oldPath, frame)),
          joined(dirPath(newDir), pathText(newPath, frame))
        );
        return;
      },
      ([, newDir]) => [newDir]
    ),
    openDir: dirMethod(
      'openDir',
      [io, CONST_U8_SLICE, OPEN_DIR_OPTIONS],
      errorUnionOf(DIR_OPEN_ERROR, DIR),
      (frame, dir, [, path, flags]) => {
        const directory = frame.runtime.io.files.openDirectory(joined(dir, pathText(path, frame)));
        const [access, iterate] = (flags as ZStruct).slots;
        return handle('dir', { directory, access, iterate });
      }
    ),
    iterate: receiverMethod('Dir.iterate', DIR, dirReceiver, [], DIR_ITERATOR, (_frame, receiver) => {
      if (!dirState(receiver).iterate) panic(PANIC.unreachable);
      return new ZStruct([receiver, 0n, undefined]);
    }),
  });
  addMembers(DIR_ITERATOR, {
    Error: typeMember(() => ITERATOR_ERROR),
    next: receiverMethod(
      'Dir.Iterator.next',
      pointerTo(DIR_ITERATOR, false),
      (sema, call) => receiverAddress(sema, call, DIR_ITERATOR),
      [io],
      errorUnionOf(ITERATOR_ERROR, optionalOf(DIR_ENTRY)),
      (frame, receiver) => directoryNext(frame, (receiver as Pointer).load() as ZStruct)
    ),
  });
}

function directoryNext(frame: Frame, iterator: ZStruct): Value {
  const [receiver, next, snapshot] = iterator.slots;
  const { directory } = dirState(receiver);
  if (!directory) panic(PANIC.unreachable);
  const saved = snapshot as NativeHandle | undefined;
  const entries = saved ? (saved.state.entries as ReturnType<DirectoryHandle['entries']>) : directory.entries();
  if (!saved) iterator.slots[2] = handle('dirEntries', { entries });
  const index = Number(next);
  const entry = entries[index];
  if (!entry) return NULL;
  iterator.slots[1] = BigInt(index + 1);
  const bytes = UTF8_ENCODER.encode(entry.name);
  frame.runtime.spend(bytes.length);
  frame.runtime.reserveStorage(bytes.length);
  const name = new Slice(new ZArray(Array.from(bytes, BigInt)), 0, bytes.length);
  return new ZStruct([name, kindValue(entry.kind)]);
}

function createFile(frame: Frame, target: string, flags: ZStruct): Value {
  const [read, truncate, exclusive] = flags.slots;
  return openPath(frame, target, read === true ? 2 : 1, {
    create: true,
    truncate: truncate === true,
    exclusive: exclusive === true,
  });
}

function makeDirectory(frame: Frame, target: string, recursive: boolean): Value {
  const files = frame.runtime.io.files;
  // A trailing slash names the same last directory.
  const kind = files.kindOf(target.replace(/(?<=.)\/+$/, ''));
  // `createDirPath` succeeds when the directory exists already, as `mkdir -p` does.
  if (recursive && kind === 'directory') return undefined;
  // A file where the last directory would go is not one, as Zig's createDirPath reports.
  if (recursive && kind === 'file') throw new FileSystemError('ENOTDIR', target);
  files.createDirectory(target, recursive);
  return undefined;
}

/** `dir.readFileAlloc(io, path, gpa, limit)`: a whole file in memory, which reaching the limit fails. */
function readFileAlloc(sema: SemaApi, call: NativeCall): TExpr {
  const receiver = dirReceiver(sema, call);
  const [ioArg, pathArg, allocatorArgument, limitArg] = expectArgs(sema, call, 4, 'readFileAlloc');
  const [io, path] = compileArgs(sema, [ioArg, pathArg], [IO_TYPE(), CONST_U8_SLICE]);
  const allocator = allocatorArg(sema, allocatorArgument);
  const [limit] = compileArgs(sema, [limitArg], [LIMIT]);
  const evaluators = [receiver, io, path, allocator, limit].map((arg) => arg.eval);
  return runtime(
    errorUnionOf(DIR_READ_FILE_ALLOC_ERROR, SLICE),
    (frame) => {
      const [directory, , name, gpa, count] = evaluators.map((evaluate) => evaluate(frame));
      return attempt(() => {
        const maximum = limitOf(count);
        const bytes = wholeFileBytes(frame, joined(dirPath(directory), pathText(name, frame)), maximum);
        if (bytes instanceof ErrorValue) return bytes;
        // Zig reads up to the limit and fails when the file reaches it.
        if ((count as bigint) !== UNLIMITED && bytes.length >= maximum) return ErrorValue.of('StreamTooLong');
        return ownBytes(frame, gpa, [...bytes]);
      });
    },
    call.span
  );
}

/** The bytes of a whole file, as `readFile` and `readFileAlloc` read them. */
function wholeFileBytes(frame: Frame, target: string, limit: number): Uint8Array | ErrorValue {
  const opened = openPath(frame, target, 0, {
    create: false,
    truncate: false,
    exclusive: false,
    allowDirectory: false,
  });
  if (opened instanceof ErrorValue) return opened;
  const descriptor = fileDescriptor(opened);
  try {
    return frame.runtime.readInput(descriptor, limit, undefined) ?? ErrorValue.of('NotOpenForReading');
  } finally {
    frame.runtime.closeDescriptor(descriptor);
  }
}

// Descriptors ---------------------------------------------------------------------------------------------------------

/** The descriptor of a `std.Io.File`: 0 to 2 for the standard streams, and more for the files the program opened. */
export function fileDescriptor(value: Value): number {
  return (value as NativeHandle).state.fd as number;
}
