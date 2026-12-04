import { resolvePath } from '../../interpreter/programIo';
import type { NativeCall } from '../natives';
import { CsThrow } from '../runtime';

/**
 * The locks that .NET takes on the files a program opens, as on Unix: a reader or writer shares a lock on its file,
 * and an operation that replaces a file, as File.Copy onto it, needs the file alone, so it fails with a sharing
 * violation while a reader or writer holds it. A lock follows its file when it is renamed.
 */
export type LockMode = 'shared' | 'exclusive';

interface Holders {
  shared: number;
  exclusive: number;
}

const holdersByFile = new WeakMap<object, Holders>();

/** Throws .NET's sharing violation when the file a path names is held in a way that excludes an open of the mode. */
export function checkLock(call: NativeCall, path: string, mode: LockMode): void {
  const file = call.frame.runtime.io.files.fileOf(path);
  const holders = file && holdersByFile.get(file);
  if (!holders || (holders.exclusive === 0 && (mode === 'shared' || holders.shared === 0))) return;
  const exception = call.frame.runtime.createException(
    'System.IO.IOException',
    `The process cannot access the file '${resolvePath(path)}' because it is being used by another process.`
  );
  throw new CsThrow(exception);
}

/** Locks a file for an open handle, returning the release of the lock, which releases it once. */
export function holdLock(file: object, mode: LockMode): () => void {
  let holders = holdersByFile.get(file);
  if (!holders) {
    holders = { shared: 0, exclusive: 0 };
    holdersByFile.set(file, holders);
  }
  holders[mode]++;
  let isHeld = true;
  return () => {
    if (!isHeld) return;
    isHeld = false;
    (holders as Holders)[mode]--;
  };
}
