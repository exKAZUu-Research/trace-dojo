import { FileSystemError } from '../../interpreter/programIo';
import type { Value } from '../arith';
import type { Runtime } from '../runtime';
import { ERROR_NUMBERS } from './appleErrno';
import { asAddress, bytesToText, readCString } from './support';

/** Reads the path that an operation of {@link attempt} takes. */
export function readPath(runtime: Runtime, value: Value | undefined): string {
  const path = bytesToText(readCString(runtime, asAddress(value)));
  // The shared file system takes an empty path for the working directory.
  if (path === '') throw new FileSystemError('ENOENT', path);
  return path;
}

/** Runs a file operation, giving `undefined` with `errno` set when the file system refuses it. */
export function attempt<T>(runtime: Runtime, operation: () => T): T | undefined {
  try {
    return operation();
  } catch (error) {
    if (!(error instanceof FileSystemError)) throw error;
    runtime.errno = ERROR_NUMBERS[error.code];
    return undefined;
  }
}
