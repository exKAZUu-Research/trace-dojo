import { mergeErrorSets } from '../semaBase';
import { errorSetOf } from '../types';

const IO_ERRORS = ['Canceled', 'Unexpected'];
const PATH_ERRORS = [...IO_ERRORS, 'NameTooLong', 'BadPathName'];

export const FILE_STAT_ERROR = errorSetOf([
  ...IO_ERRORS,
  'SystemResources',
  'AccessDenied',
  'PermissionDenied',
  'Streaming',
]);
const fileReadError = errorSetOf([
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

export const FILE_OPEN_ERROR = errorSetOf([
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

export const DIR_OPEN_ERROR = errorSetOf([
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

export const DIR_ACCESS_ERROR = errorSetOf([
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

export const DIR_CREATE_ERROR = errorSetOf([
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

export const DIR_DELETE_FILE_ERROR = errorSetOf([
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

export const DIR_DELETE_ERROR = errorSetOf([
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

export const DIR_RENAME_ERROR = errorSetOf([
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

export const DIR_STAT_FILE_ERROR = mergeErrorSets(FILE_OPEN_ERROR, FILE_STAT_ERROR);
export const DIR_CREATE_PATH_ERROR = mergeErrorSets(DIR_CREATE_ERROR, DIR_STAT_FILE_ERROR);
export const DIR_READ_FILE_ERROR = mergeErrorSets(FILE_OPEN_ERROR, fileReadError);
export const DIR_READ_FILE_ALLOC_ERROR = mergeErrorSets(
  DIR_READ_FILE_ERROR,
  errorSetOf(['OutOfMemory', 'StreamTooLong'])
);
