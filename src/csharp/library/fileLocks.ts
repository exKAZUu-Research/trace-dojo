import { resolvePath } from '../../interpreter/programIo';
import type { NativeCall } from '../natives';
import { CsThrow } from '../runtime';

/**
 * The locks that .NET takes on the files a program opens, as on Unix: readers and writers share a lock on their file,
 * and File.Copy onto a file needs it alone, so it fails with a sharing violation while a reader or writer holds it. A
 * lock follows its file when it is renamed.
 */
const holdersByFile = new WeakMap<object, number>();

/** Throws .NET's sharing violation when a reader or writer holds the file a path names. */
export function checkUnheld(call: NativeCall, path: string): void {
  const file = call.frame.runtime.io.files.fileOf(path);
  if (!file || !holdersByFile.get(file)) return;
  const exception = call.frame.runtime.createException(
    'System.IO.IOException',
    `The process cannot access the file '${resolvePath(path)}' because it is being used by another process.`
  );
  throw new CsThrow(exception);
}

/** Locks a file for an open reader or writer, returning the release of the lock, which releases it once. */
export function holdLock(file: object): () => void {
  holdersByFile.set(file, (holdersByFile.get(file) ?? 0) + 1);
  let isHeld = true;
  return () => {
    if (!isHeld) return;
    isHeld = false;
    holdersByFile.set(file, (holdersByFile.get(file) ?? 1) - 1);
  };
}
