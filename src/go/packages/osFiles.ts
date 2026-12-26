import { FileSystemError } from '../../interpreter/programIo';
import { utf8Decode, utf8Encode } from '../literals';
import { currentRuntime, definePackage, fn, nativeFunction } from '../native';
import { GoFatal } from '../runtime';
import type { Slice } from '../values';
import { makeBytes } from './io';
import { FILE_MODE, fileError } from './osErrors';
import { cleanPath } from './paths';
import { BYTES, ERROR_TYPE, spendFor, STRING } from './support';

export const FILE_FUNCTIONS = {
  ReadFile: nativeFunction('ReadFile', fn([STRING], [BYTES, ERROR_TYPE]), ([name]) => {
    try {
      const path = filePath(name as string);
      const data = currentRuntime().io.files.readBytes(path);
      // Go's os.ReadFile reserves a byte for the EOF read and uses a minimum buffer of 512 bytes.
      const result = makeBytes(data.length, Math.max(data.length + 1, 512));
      for (const [index, byte] of data.entries()) result.set(index, BigInt(byte));
      return [result, undefined];
    } catch (error) {
      if (!(error instanceof FileSystemError)) throw error;
      const directory = error.code === 'EISDIR';
      return [
        directory ? makeBytes(0, 512) : undefined,
        fileError(directory ? 'read' : 'open', name as string, error.code),
      ];
    }
  }),
  WriteFile: nativeFunction('WriteFile', fn([STRING, BYTES, FILE_MODE], [ERROR_TYPE]), ([name, data, permissions]) => {
    try {
      const path = filePath(name as string);
      const files = currentRuntime().io.files;
      if ((Number(permissions) & 0o600) !== 0o600 && !files.kindOf(path, 'propagate')) {
        throw new GoFatal('所有者が読み書きできないファイルの作成は、この採点環境では使えません。');
      }
      const text = fileContents(data as Slice | undefined);
      const file = files.open(path, { create: 'always', truncate: true, append: false });
      file.write(text);
      return;
    } catch (error) {
      if (!(error instanceof FileSystemError)) throw error;
      return fileError('open', name as string, error.code);
    }
  }),
};

export const IOUTIL_PACKAGE = definePackage('io/ioutil', FILE_FUNCTIONS, [
  'Discard',
  'NopCloser',
  'ReadAll',
  'ReadDir',
  'TempDir',
  'TempFile',
]);

function filePath(name: string): string {
  spendFor(name.length);
  if (!name) throw new FileSystemError('ENOENT', name);
  if (name.includes('\0')) throw new FileSystemError('EINVAL', name);
  const path = utf8Decode(name);
  if (utf8Encode(path) !== name) throw new GoFatal('UTF-8 以外のファイル名は、この採点環境では使えません。');
  if (currentRuntime().io.files.resolveStreamPath(path) || cleanPath('/' + path) === '/dev/null') {
    throw new GoFatal('デバイスファイルの読み書きは、この採点環境では使えません。');
  }
  return path;
}

const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function fileContents(data: Slice | undefined): string {
  if (!data) return '';
  spendFor(data.length);
  const bytes = Uint8Array.from({ length: data.length }, (_, index) => Number(data.get(index)));
  try {
    return decoder.decode(bytes);
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    throw new GoFatal('UTF-8 以外のファイルへの書き込みは、この採点環境では使えません。');
  }
}
