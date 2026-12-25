import type { VirtualFileSystem } from '../../interpreter/programIo';
import { defineAttribute } from '../attributeDescriptors';
import { newBytes, PyBytes } from '../bytesValues';
import { filePathOf, fileSystemCall, osError } from '../fileErrors';
import { isTruthy } from '../objects';
import { currentRuntime } from '../runtimeContext';
import { builtinClass, newList, None, unbox } from '../types';
import { UnsupportedFeatureError } from '../unsupported';
import { registerUnsupportedClassAttributes } from '../unsupportedAttributes';
import { PyOpaque, type PyValue } from '../values';
import { clinicFunction } from './clinicArgs';

// The functions of os that work on the run's virtual file system, whose files have a kind and a size but no owner,
// times, or permissions.

type Arguments = (PyValue | undefined)[];

const statResultClass = builtinClass('stat_result');
statResultClass.module = 'os';
defineAttribute(statResultClass, 'st_mode', (self) => (statOf(self).kind === 'directory' ? 0o4_0755n : 0o10_0644n));
defineAttribute(statResultClass, 'st_size', (self) => {
  const { kind, byteLength } = statOf(self);
  if (kind === 'directory') throw new UnsupportedFeatureError('ディレクトリの大きさ（st_size）');
  return BigInt(byteLength);
});
registerUnsupportedClassAttributes(
  'os.stat_result',
  Object.fromEntries(
    ['ino', 'dev', 'nlink', 'uid', 'gid', 'atime', 'mtime', 'ctime', 'birthtime', 'atime_ns', 'mtime_ns', 'ctime_ns']
      .map((name) => `st_${name}`)
      .map((name) => [name, `ファイルの日時や所有者などの情報（${name}）`])
  )
);

type Stat = NonNullable<ReturnType<VirtualFileSystem['stat']>>;
const statOf = (self: PyValue): Stat => (self as PyOpaque).data as Stat;

export function osFileFunctions(): [string, PyValue][] {
  return [
    ['stat_result', statResultClass],
    fileFunction('stat', ['path'], 1, stat, ['dir_fd', 'follow_symlinks']),
    fileFunction('lstat', ['path'], 1, stat),
    fileFunction(
      'listdir',
      ['path'],
      0,
      ([path = None]) => {
        const directory = path === None ? '.' : path;
        const names = onFiles(directory, (files, name) => files.list(name));
        return newList(
          unbox(directory) instanceof PyBytes ? names.map((name) => newBytes(new TextEncoder().encode(name))) : names
        );
      },
      []
    ),
    fileFunction('mkdir', ['path', 'mode'], 1, ([path]) => {
      onFiles(path, (files, name) => files.createDirectory(name, false));
      return None;
    }),
    fileFunction(
      'makedirs',
      ['name', 'mode', 'exist_ok'],
      1,
      ([path, , existOk = false]) => {
        onFiles(path, (files, name) => {
          if (files.kindOf(name) !== undefined && !(isTruthy(existOk) && files.kindOf(name) === 'directory')) {
            throw osError(17n, path);
          }
          files.createDirectory(name, true);
        });
        return None;
      },
      []
    ),
    fileFunction('remove', ['path'], 1, removeFile),
    fileFunction('unlink', ['path'], 1, removeFile),
    fileFunction('rmdir', ['path'], 1, ([path]) => {
      onFiles(path, (files, name) => files.remove(name, 'directory'));
      return None;
    }),
    fileFunction('rename', ['src', 'dst'], 2, renameFile, ['src_dir_fd', 'dst_dir_fd']),
    fileFunction('replace', ['src', 'dst'], 2, renameFile, ['src_dir_fd', 'dst_dir_fd']),
  ];
}

function fileFunction(
  name: string,
  params: string[],
  required: number,
  run: (args: Arguments) => PyValue,
  keywordOnly = ['dir_fd']
): [string, PyValue] {
  const spec = { name, params, positionalOnly: 0, required, keywordOnly };
  return [
    name,
    clinicFunction(spec, (bound) => {
      const descriptor = bound.slice(params.length).find((value) => typeof value === 'bigint');
      if (descriptor !== undefined) throw new UnsupportedFeatureError('ファイル記述子で指定するディレクトリ（dir_fd）');
      return run(bound);
    }),
  ];
}

function stat([path]: Arguments): PyValue {
  return new PyOpaque(
    statResultClass,
    'os.stat_result',
    onFiles(path, (files, name) => {
      const result = files.stat(name, 'propagate');
      if (!result) throw osError(2n, path);
      return result;
    })
  );
}

function removeFile([path]: Arguments): PyValue {
  onFiles(path, (files, name) => {
    // macOS refuses to unlink a directory with EPERM.
    if (files.kindOf(name) === 'directory') throw osError(1n, path);
    files.remove(name, 'file');
  });
  return None;
}

function renameFile([source, target]: Arguments): PyValue {
  const from = filePathOf(source as PyValue);
  const to = filePathOf(target as PyValue);
  fileSystemCall(() => currentRuntime().io.files.rename(from, to), source as PyValue, target);
  return None;
}

function onFiles<T>(path: PyValue | undefined, operation: (files: VirtualFileSystem, name: string) => T): T {
  const name = filePathOf(path as PyValue);
  return fileSystemCall(() => operation(currentRuntime().io.files, name), path as PyValue);
}
