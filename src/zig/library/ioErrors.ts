import { ANYERROR, type ErrorSetType, nativeErrorSetOf } from '../types';

// The relative order of the file and directory errors in Zig 0.17.1's reflected sets.
const FILESYSTEM_ERROR_ORDER = [
  'Canceled',
  'InputOutput',
  'SystemResources',
  'IsDir',
  'ConnectionResetByPeer',
  'NotOpenForReading',
  'SocketUnconnected',
  'WouldBlock',
  'AccessDenied',
  'LockViolation',
  'Unexpected',
  'DiskQuota',
  'FileTooBig',
  'NoSpaceLeft',
  'DeviceBusy',
  'PermissionDenied',
  'BrokenPipe',
  'NotOpenForWriting',
  'NoDevice',
  'FileBusy',
  'ProcessFdQuotaExceeded',
  'SystemFdQuotaExceeded',
  'PathAlreadyExists',
  'SymLinkLoop',
  'LinkQuotaExceeded',
  'FileNotFound',
  'NotDir',
  'ReadOnlyFileSystem',
  'NetworkNotFound',
  'NameTooLong',
  'BadPathName',
  'FileSystem',
  'PipeBusy',
  'AntivirusInterference',
  'DirNotEmpty',
  'FileLocksUnsupported',
  'CrossDevice',
  'Streaming',
  'OutOfMemory',
  'HardwareFailure',
  'StreamTooLong',
];
const errorRank = new Map(FILESYSTEM_ERROR_ORDER.map((name, index) => [name, index]));

export function fileSystemErrorSet(names: Iterable<string>): ErrorSetType {
  return nativeErrorSetOf([...new Set(names)].toSorted((left, right) => fileErrorRank(left) - fileErrorRank(right)));
}

function fileErrorRank(name: string): number {
  return errorRank.get(name) ?? FILESYSTEM_ERROR_ORDER.length;
}

export function mergeFileSystemErrors(a: ErrorSetType, b: ErrorSetType): ErrorSetType {
  if (!a.names || !b.names) return ANYERROR;
  return fileSystemErrorSet([...a.names, ...b.names]);
}

const IO_ERRORS = ['Canceled', 'Unexpected'];
const PATH_ERRORS = [...IO_ERRORS, 'NameTooLong', 'BadPathName'];

export const FILE_STAT_ERROR = fileSystemErrorSet([
  ...IO_ERRORS,
  'SystemResources',
  'AccessDenied',
  'PermissionDenied',
  'Streaming',
]);
const fileReadError = fileSystemErrorSet([
  ...IO_ERRORS,
  'InputOutput',
  'SystemResources',
  'IsDir',
  'ConnectionResetByPeer',
  'NotOpenForReading',
  'SocketUnconnected',
  'WouldBlock',
  'AccessDenied',
  'LockViolation',
]);

export const FILE_OPEN_ERROR = fileSystemErrorSet([
  ...PATH_ERRORS,
  'PipeBusy',
  'NoDevice',
  'NetworkNotFound',
  'AntivirusInterference',
  'AccessDenied',
  'PermissionDenied',
  'SymLinkLoop',
  'ProcessFdQuotaExceeded',
  'SystemFdQuotaExceeded',
  'FileNotFound',
  'SystemResources',
  'FileTooBig',
  'IsDir',
  'NoSpaceLeft',
  'NotDir',
  'PathAlreadyExists',
  'ReadOnlyFileSystem',
  'DeviceBusy',
  'FileLocksUnsupported',
  'FileBusy',
  'WouldBlock',
]);

export const DIR_OPEN_ERROR = fileSystemErrorSet([
  ...PATH_ERRORS,
  'FileNotFound',
  'NotDir',
  'AccessDenied',
  'PermissionDenied',
  'SymLinkLoop',
  'ProcessFdQuotaExceeded',
  'SystemFdQuotaExceeded',
  'NoDevice',
  'SystemResources',
  'NetworkNotFound',
]);

export const DIR_ACCESS_ERROR = fileSystemErrorSet([
  ...PATH_ERRORS,
  'AccessDenied',
  'PermissionDenied',
  'FileNotFound',
  'InputOutput',
  'SystemResources',
  'FileBusy',
  'SymLinkLoop',
  'ReadOnlyFileSystem',
]);

export const DIR_CREATE_ERROR = fileSystemErrorSet([
  ...PATH_ERRORS,
  'AccessDenied',
  'PermissionDenied',
  'DiskQuota',
  'PathAlreadyExists',
  'SymLinkLoop',
  'LinkQuotaExceeded',
  'FileNotFound',
  'SystemResources',
  'NoSpaceLeft',
  'NotDir',
  'ReadOnlyFileSystem',
  'NoDevice',
  'NetworkNotFound',
]);

export const DIR_DELETE_FILE_ERROR = fileSystemErrorSet([
  ...PATH_ERRORS,
  'FileNotFound',
  'AccessDenied',
  'PermissionDenied',
  'FileBusy',
  'FileSystem',
  'IsDir',
  'SymLinkLoop',
  'NotDir',
  'SystemResources',
  'ReadOnlyFileSystem',
  'NetworkNotFound',
]);

export const DIR_DELETE_ERROR = fileSystemErrorSet([
  ...PATH_ERRORS,
  'DirNotEmpty',
  'FileNotFound',
  'AccessDenied',
  'PermissionDenied',
  'FileBusy',
  'FileSystem',
  'SymLinkLoop',
  'NotDir',
  'SystemResources',
  'ReadOnlyFileSystem',
  'NetworkNotFound',
]);

export const DIR_RENAME_ERROR = fileSystemErrorSet([
  ...PATH_ERRORS,
  'AccessDenied',
  'DirNotEmpty',
  'PermissionDenied',
  'FileBusy',
  'DiskQuota',
  'IsDir',
  'SymLinkLoop',
  'LinkQuotaExceeded',
  'FileNotFound',
  'NotDir',
  'SystemResources',
  'NoSpaceLeft',
  'ReadOnlyFileSystem',
  'CrossDevice',
  'NoDevice',
  'PipeBusy',
  'NetworkNotFound',
  'AntivirusInterference',
  'HardwareFailure',
]);

export const DIR_STAT_FILE_ERROR = mergeFileSystemErrors(FILE_OPEN_ERROR, FILE_STAT_ERROR);
export const DIR_CREATE_PATH_ERROR = mergeFileSystemErrors(DIR_CREATE_ERROR, DIR_STAT_FILE_ERROR);
export const DIR_READ_FILE_ERROR = mergeFileSystemErrors(FILE_OPEN_ERROR, fileReadError);
export const DIR_READ_FILE_ALLOC_ERROR = mergeFileSystemErrors(
  DIR_READ_FILE_ERROR,
  fileSystemErrorSet(['OutOfMemory', 'StreamTooLong'])
);
