import { FileSystemError, type FileSystemErrorCode, WORKING_DIRECTORY } from '../interpreter/programIo';
import { PyBytes } from './bytesValues';
import { decodeBytes } from './codecs';
import { ERROR_MESSAGES } from './data/osValues';
import { bindValue, callValue, lookupSpecial } from './objects';
import { currentRuntime } from './runtimeContext';
import { exceptionClassNamed, None, typeError, typeName, unbox, valueError } from './types';
import { UnsupportedFeatureError } from './unsupported';
import { PyError, type PyInstance, type PyValue } from './values';

/** macOS's error numbers, which `sys.platform` here tells programs to expect. */
const ERROR_NUMBERS: Record<FileSystemErrorCode, bigint> = {
  ENOENT: 2n,
  EEXIST: 17n,
  ENOTDIR: 20n,
  EISDIR: 21n,
  EINVAL: 22n,
  ENOTEMPTY: 66n,
};

/**
 * Runs an operation of the virtual file system, raising the OSError CPython raises where the operation fails, which names
 * the paths `fspath` gave.
 */
export function fileSystemCall<T>(operation: () => T, name?: PyValue, target?: PyValue): T {
  try {
    return operation();
  } catch (error) {
    if (error instanceof FileSystemError) throw osError(ERROR_NUMBERS[error.code], name, target);
    throw error;
  }
}

export function osError(code: bigint, name?: PyValue, target?: PyValue): PyError {
  const args: PyValue[] = [code, ERROR_MESSAGES[Number(code)]];
  if (name !== undefined) args.push(name);
  if (target !== undefined) args.push(None, target);
  return new PyError(callValue(exceptionClassNamed('OSError'), args) as PyInstance);
}

export function workingDirectory(): string {
  return fileSystemCall(() => currentRuntime().workingDirectory?.path() ?? WORKING_DIRECTORY);
}

export function filePathOf(value: PyValue): string {
  const path = unbox(value);
  const text = path instanceof PyBytes ? decodeBytes(path.data, 'utf8', 'surrogateescape') : (path as string);
  if (text.includes('\0')) throw valueError('embedded null character in path');
  if (/^\/dev(?:\/|$)/.test(text)) throw new UnsupportedFeatureError(`デバイスのファイル（${text}）`);
  if (!text) throw osError(2n, value);
  if (text.startsWith('/')) return text;
  const directory = workingDirectory();
  return directory === '/' ? text : `${directory}/${text}`;
}

/** `os.fspath`: a path as a str or bytes, asking any other object for its `__fspath__`. */
export function fspath(value: PyValue): PyValue {
  if (isPath(value)) return value;
  const method = lookupSpecial(value, '__fspath__');
  if (method === undefined) {
    throw typeError(`expected str, bytes or os.PathLike object, not ${typeName(value)}`);
  }
  const result = callValue(bindValue(method, value), []);
  if (isPath(result)) return result;
  throw typeError(`expected ${typeName(value)}.__fspath__() to return str or bytes, not ${typeName(result)}`);
}

function isPath(value: PyValue): boolean {
  const payload = unbox(value);
  return typeof payload === 'string' || (payload instanceof PyBytes && !payload.isMutable);
}
