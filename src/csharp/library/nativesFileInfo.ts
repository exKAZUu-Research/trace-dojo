import { FileSystemError } from '../../interpreter/programIo';
import { defineNatives, type NativeCall, type NativeMethod } from '../natives';
import { type CsObject, type Value } from '../values';
import {
  copyFile,
  deleteDirectory,
  deleteFile,
  entryPaths,
  fileSystemEnumerable,
  fileSystemInfo,
  type FileSystemInfoState,
  moveFile,
  newReader,
  newWriter,
  openFileReader,
  searchOf,
  throwException,
  utf8Length,
  withFiles,
} from './nativesIo';
import { fileNameOf, fullPathOf, pathArgument, trimEnd, valueText } from './nativesPath';
import { openFileWriter } from './nativesStreams';
import { fail, libraryType, newArray } from './support';

// FileInfo and DirectoryInfo, whose `Exists` and `Length` show what was there when they last looked, as in .NET.

function stateOf(receiver: Value): FileSystemInfoState {
  return (receiver as CsObject).native as FileSystemInfoState;
}

function refresh(call: NativeCall, state: FileSystemInfoState): void {
  const files = call.frame.runtime.io.files;
  let stream: ReturnType<typeof files.resolveStreamPath>;
  try {
    stream = files.resolveStreamPath(state.fullPath);
  } catch (error) {
    // A path through a missing directory or a file names nothing, as File.Exists finds.
    if (!(error instanceof FileSystemError)) throw error;
    state.found = undefined;
    state.length = undefined;
    return;
  }
  // A standard stream, as `/dev/stdin`, exists as a file whose length a stream does not have.
  if (stream !== undefined) {
    state.found = 'file';
    state.length = 0;
    return;
  }
  const found = files.kindOf(state.fullPath);
  state.found = found;
  state.length = found === 'file' ? utf8Length(files.readFile(state.fullPath)) : undefined;
}

function found(call: NativeCall, receiver: Value): 'file' | 'directory' | undefined {
  const state = stateOf(receiver);
  if (state.found === 'unread') refresh(call, state);
  return state.found as 'file' | 'directory' | undefined;
}

/** Makes the next look read the path again, as .NET does after an operation of the object that changes it. */
function invalidate(receiver: Value): void {
  stateOf(receiver).found = 'unread';
}

/** The argument of a constructor, whose null .NET names by the constructor's parameter and whose empty text by `path`. */
function constructorPath(value: Value, paramName: string): string {
  if (value === undefined) fail('System.ArgumentNullException', 'Value cannot be null.', paramName);
  return pathArgument(value);
}

/** The full path without its final separators, which the root keeps. */
function trimmedFullPath(receiver: Value): string {
  return trimEnd(stateOf(receiver).fullPath);
}

/** The directory holding a full path, or `undefined` for the root, as `Path.GetDirectoryName` gives it. */
function directoryOf(fullPath: string): string | undefined {
  if (fullPath === '/') return undefined;
  const slash = fullPath.lastIndexOf('/');
  return slash === 0 ? '/' : fullPath.slice(0, slash);
}

/** A DirectoryInfo's entries of a kind, or of either kind, by the search of an overload with or without one. */
const infoEntries =
  (kind?: 'file' | 'directory', isDeferred = false): NativeMethod =>
  (call, receiver, args) => {
    const files = call.frame.runtime.io.files;
    const { pattern, recursive } = searchOf(call, args);
    const directory = stateOf(receiver).fullPath;
    const type = libraryType(
      call,
      kind === undefined
        ? 'System.IO.FileSystemInfo'
        : kind === 'file'
          ? 'System.IO.FileInfo'
          : 'System.IO.DirectoryInfo'
    );
    const list = (): CsObject[] =>
      entryPaths(call, directory, pattern, kind, recursive).map((path) =>
        fileSystemInfo(call, kind ?? files.kindOf(path) ?? 'file', path)
      );
    return isDeferred ? fileSystemEnumerable(call, directory, type, list) : newArray(call, type, list());
  };

defineNatives({
  'System.IO.FileSystemInfo.get_FullName': (_call, receiver) => stateOf(receiver).fullPath,
  'System.IO.FileSystemInfo.get_Extension': (_call, receiver) => {
    // Unlike Path.GetExtension, a final dot counts as the extension.
    const { fullPath } = stateOf(receiver);
    const dot = fullPath.lastIndexOf('.');
    return dot > fullPath.lastIndexOf('/') ? fullPath.slice(dot) : '';
  },
  'System.IO.FileSystemInfo.Refresh': (call, receiver) => {
    refresh(call, stateOf(receiver));
  },
  'System.IO.FileSystemInfo.ToString': (_call, receiver) => stateOf(receiver).originalPath,

  'System.IO.FileInfo..ctor': (call, receiver, [path]) => {
    const created = fileSystemInfo(call, 'file', constructorPath(path as Value, 'fileName'));
    (receiver as CsObject).native = created.native;
  },
  'System.IO.FileInfo.get_Name': (_call, receiver) => fileNameOf(stateOf(receiver).fullPath),
  'System.IO.FileInfo.get_Exists': (call, receiver) => found(call, receiver) === 'file',
  'System.IO.FileInfo.get_Length': (call, receiver) => {
    const state = stateOf(receiver);
    if (found(call, receiver) !== 'file' || state.length === undefined)
      throwException(
        call,
        'System.IO.FileNotFoundException',
        `Could not find file '${state.fullPath}'.`,
        state.fullPath
      );
    return BigInt(state.length);
  },
  'System.IO.FileInfo.get_DirectoryName': (_call, receiver) => directoryOf(stateOf(receiver).fullPath),
  'System.IO.FileInfo.get_Directory': (call, receiver) => {
    const directory = directoryOf(stateOf(receiver).fullPath);
    return directory === undefined ? undefined : fileSystemInfo(call, 'directory', directory);
  },
  'System.IO.FileInfo.Delete': (call, receiver) => {
    deleteFile(call, stateOf(receiver).fullPath);
    invalidate(receiver);
  },
  'System.IO.FileInfo.CopyTo(string)': (call, receiver, [target]) => copyTo(call, receiver, target as Value, false),
  'System.IO.FileInfo.CopyTo(string, bool)': (call, receiver, [target, overwrite]) =>
    copyTo(call, receiver, target as Value, overwrite as boolean),
  'System.IO.FileInfo.MoveTo(string)': (call, receiver, [target]) => {
    moveTo(call, receiver, target as Value, false);
  },
  'System.IO.FileInfo.MoveTo(string, bool)': (call, receiver, [target, overwrite]) => {
    moveTo(call, receiver, target as Value, overwrite as boolean);
  },
  'System.IO.FileInfo.OpenText': (call, receiver) =>
    newReader(call, 'System.IO.StreamReader', openFileReader(call, stateOf(receiver).fullPath)),
  'System.IO.FileInfo.CreateText': (call, receiver) => {
    const writer = newWriter(call, 'System.IO.StreamWriter', openFileWriter(call, stateOf(receiver).fullPath, false));
    invalidate(receiver);
    return writer;
  },
  'System.IO.FileInfo.AppendText': (call, receiver) => {
    const writer = newWriter(call, 'System.IO.StreamWriter', openFileWriter(call, stateOf(receiver).fullPath, true));
    invalidate(receiver);
    return writer;
  },

  'System.IO.DirectoryInfo..ctor': (call, receiver, [path]) => {
    const created = fileSystemInfo(call, 'directory', constructorPath(path as Value, 'path'));
    (receiver as CsObject).native = created.native;
  },
  'System.IO.DirectoryInfo.get_Name': (_call, receiver) => {
    const trimmed = trimmedFullPath(receiver);
    return trimmed === '/' ? '/' : fileNameOf(trimmed);
  },
  'System.IO.DirectoryInfo.get_Exists': (call, receiver) => found(call, receiver) === 'directory',
  'System.IO.DirectoryInfo.get_Parent': (call, receiver) => {
    const parent = directoryOf(trimmedFullPath(receiver));
    return parent === undefined ? undefined : fileSystemInfo(call, 'directory', parent);
  },
  'System.IO.DirectoryInfo.get_Root': (call) => fileSystemInfo(call, 'directory', '/'),
  'System.IO.DirectoryInfo.Create': (call, receiver) => {
    const files = call.frame.runtime.io.files;
    withFiles(call, () => files.createDirectory(stateOf(receiver).fullPath, true), 'directory');
    invalidate(receiver);
  },
  'System.IO.DirectoryInfo.CreateSubdirectory': (call, receiver, [path]) =>
    createSubdirectory(call, receiver, path as Value),
  'System.IO.DirectoryInfo.Delete()': (call, receiver) => {
    deleteDirectory(call, stateOf(receiver).fullPath, false);
    invalidate(receiver);
  },
  'System.IO.DirectoryInfo.Delete(bool)': (call, receiver, [recursive]) => {
    deleteDirectory(call, stateOf(receiver).fullPath, recursive as boolean);
    invalidate(receiver);
  },
  'System.IO.DirectoryInfo.GetFiles': infoEntries('file'),
  'System.IO.DirectoryInfo.GetDirectories': infoEntries('directory'),
  'System.IO.DirectoryInfo.GetFileSystemInfos': infoEntries(),
  'System.IO.DirectoryInfo.EnumerateFiles': infoEntries('file', true),
  'System.IO.DirectoryInfo.EnumerateDirectories': infoEntries('directory', true),
  'System.IO.DirectoryInfo.EnumerateFileSystemInfos': infoEntries(undefined, true),
  'System.IO.DirectoryInfo.MoveTo': (call, receiver, [target]) => {
    moveDirectory(call, receiver, target as Value);
  },
});

function copyTo(call: NativeCall, receiver: Value, target: Value, overwrite: boolean): CsObject {
  copyFile(call, stateOf(receiver).fullPath, target, overwrite);
  // The copy's object knows the copy by its full path, which its `ToString` shows.
  return fileSystemInfo(call, 'file', fullPathOf(valueText(target)));
}

function moveTo(call: NativeCall, receiver: Value, target: Value, overwrite: boolean): void {
  moveFile(call, stateOf(receiver).fullPath, target, overwrite);
  const state = stateOf(receiver);
  state.originalPath = valueText(target);
  state.fullPath = fullPathOf(state.originalPath);
  invalidate(receiver);
}

/** `CreateSubdirectory`, which accepts only a path inside the directory or the directory itself. */
function createSubdirectory(call: NativeCall, receiver: Value, path: Value): CsObject {
  if (path === undefined) fail('System.ArgumentNullException', 'Value cannot be null.', 'path');
  const text = valueText(path);
  if (text.trim() === '')
    fail('System.ArgumentException', 'Path cannot be the empty string or all whitespace.', 'path');
  if (text.startsWith('/'))
    fail('System.ArgumentException', 'Second path fragment must not be a drive or UNC name.', 'path');
  const { fullPath } = stateOf(receiver);
  const created = fullPathOf(`${fullPath}/${text}`);
  const trimmedCreated = trimEnd(created);
  const trimmedCurrent = trimEnd(fullPath);
  const isInside =
    trimmedCreated === trimmedCurrent ||
    trimmedCreated.startsWith(trimmedCurrent.endsWith('/') ? trimmedCurrent : `${trimmedCurrent}/`);
  if (!isInside)
    fail(
      'System.ArgumentException',
      `The directory specified, '${text}', is not a subdirectory of '${fullPath}'.`,
      'path'
    );
  withFiles(call, () => call.frame.runtime.io.files.createDirectory(created, true), 'directory');
  return fileSystemInfo(call, 'directory', created);
}

/** `DirectoryInfo.MoveTo`, after which the object names the moved directory by its full path with a final separator. */
function moveDirectory(call: NativeCall, receiver: Value, target: Value): void {
  const destination = fullPathOf(pathArgument(target, 'destDirName'));
  const state = stateOf(receiver);
  movePath(call, state.fullPath, destination);
  state.originalPath = valueText(target);
  state.fullPath = `${trimEnd(destination)}/`;
  invalidate(receiver);
}

/**
 * Moves a directory, or a file, between full paths as .NET's `FileSystem.MoveDirectory` does on Unix, where a source
 * with a final separator names only a directory.
 */
function movePath(call: NativeCall, source: string, destination: string): void {
  const files = call.frame.runtime.io.files;
  const trimmedSource = trimEnd(source);
  const notFound = (): never =>
    throwException(call, 'System.IO.DirectoryNotFoundException', `Could not find a part of the path '${source}'.`);
  if (trimmedSource === trimEnd(destination))
    throwException(call, 'System.IO.IOException', 'Source and destination path must be different.');
  const kind = files.kindOf(trimmedSource);
  if (kind === undefined || (kind === 'file' && source.endsWith('/'))) notFound();
  if (files.kindOf(destination) !== undefined)
    throwException(
      call,
      'System.IO.IOException',
      `Cannot create '${destination}' because a file or directory with the same name already exists.`
    );
  try {
    files.rename(trimmedSource, trimEnd(destination));
  } catch (error) {
    if (!(error instanceof FileSystemError)) throw error;
    if (error.code === 'EINVAL') throwException(call, 'System.IO.IOException', 'Invalid argument');
    notFound();
  }
}

defineNatives({
  'System.IO.Directory.Move': (call, _receiver, [source, destination]) => {
    const sourcePath = fullPathOf(pathArgument(source as Value, 'sourceDirName'));
    movePath(call, sourcePath, fullPathOf(pathArgument(destination as Value, 'destDirName')));
  },
  // The directory of the full path, as Path.GetDirectoryName gives it, so a final separator drops only itself.
  'System.IO.Directory.GetParent': (call, _receiver, [path]) => {
    const parent = directoryOf(fullPathOf(pathArgument(path as Value)));
    return parent === undefined ? undefined : fileSystemInfo(call, 'directory', parent);
  },
});
