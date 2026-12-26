import type { FileHandle, OpenMode } from '../interpreter/programIo';
import { defineAttribute } from './attributeDescriptors';
import { newBytes, requireBytesLike } from './bytesValues';
import { pyRepr } from './conversions';
import { method } from './define';
import { builtinClassesWithDict, ownDict } from './descriptors';
import { filePathOf, fileSystemCall, fspath, osError } from './fileErrors';
import { defineNew } from './instances';
import { clinicArgs, clinicMethod, type ClinicSpec } from './modules/clinicArgs';
import { toIndex } from './numbers';
import { callValue, getAttribute, isTruthy } from './objects';
import type { Runtime } from './runtime';
import { currentRuntime } from './runtimeContext';
import {
  builtinClass,
  exceptionClassNamed,
  newException,
  None,
  stringValue,
  typeError,
  typeName,
  valueError,
} from './types';
import { UnsupportedFeatureError } from './unsupported';
import { type Kwargs, type PyClass, PyError, PyOpaque, type PyValue } from './values';
import { withWritableBuffer } from './writableBuffer';

export interface RawStream {
  readonly mode: string;
  readonly closefd: boolean;
  readonly readable: boolean;
  readonly writable: boolean;
  isClosed: boolean;
  readInto: (destination: Uint8Array) => number;
  file?: OpenFile;
}

interface OpenFile {
  handle: FileHandle;
  position: number;
  appending: boolean;
}

const SPEC: ClinicSpec = {
  name: 'FileIO',
  params: ['file', 'mode', 'closefd', 'opener'],
  positionalOnly: 0,
  required: 1,
};

const streamOf = (value: PyValue): RawStream => (value as PyOpaque).data as RawStream;

// code-gauge-allow functionNcss -- Registers one native class's I/O operations and read-only attributes together.
export function createFileIOClass(runtime: Runtime, rawBase: PyClass): PyClass {
  const rawClass = builtinClass('FileIO', rawBase);
  rawClass.module = '_io';
  rawClass.typeName = '_io.FileIO';
  rawClass.construct = openRawFile;
  defineNew(rawClass, openRawFile);
  method(rawClass, '__init__', 'takes', 0, Number.POSITIVE_INFINITY, () => None);
  builtinClassesWithDict.add(rawClass);
  clinicMethod(rawClass, { name: 'readinto', params: ['buffer'], positionalOnly: 1, required: 1 }, (self, [target]) =>
    withWritableBuffer(target as PyValue, { name: 'readinto', position: 1 }, (view) => {
      const stream = readableStreamOf(self);
      const count = stream.readInto(view.source.data.subarray(view.offset, view.offset + view.nbytes));
      runtime.spendNative(Math.ceil(count / 64));
      return BigInt(count);
    })
  );
  method(rawClass, 'read', 'expected', 0, 1, (self, [size]) => {
    const { file } = readableStreamOf(self);
    const count = size === undefined || size === None ? -1n : toIndex(size);
    return file ? readFile(file, count) : callValue(getAttribute(rawBase, 'read'), [self, count]);
  });
  method(rawClass, 'readall', 'none', 0, 0, (self) => {
    const { file } = readableStreamOf(self);
    return file ? readFile(file) : callValue(getAttribute(rawBase, 'readall'), [self]);
  });
  method(rawClass, 'close', 'none', 0, 0, (self) => {
    try {
      return callValue(getAttribute(rawBase, 'close'), [self]);
    } finally {
      const stream = streamOf(self);
      stream.isClosed = true;
      stream.file?.handle.close();
    }
  });
  for (const [name, answer] of [
    ['readable', (stream: RawStream) => stream.readable],
    ['writable', (stream: RawStream) => stream.writable],
    ['seekable', (stream: RawStream) => stream.file !== undefined],
    ['isatty', () => false],
  ] as const) {
    method(rawClass, name, 'none', 0, 0, (self) => answer(openStreamOf(self)));
  }
  method(rawClass, 'fileno', 'none', 0, 0, (self) => {
    if (openStreamOf(self).file) throw new UnsupportedFeatureError('ファイル記述子の番号（fileno()）');
    return 0n;
  });
  defineFileMethods(rawClass);
  method(rawClass, '__repr__', 'none', 0, 0, fileRepr);
  defineAttribute(rawClass, 'closed', (self) => streamOf(self).isClosed);
  defineAttribute(rawClass, 'mode', (self) => streamOf(self).mode);
  defineAttribute(rawClass, 'closefd', (self) => streamOf(self).closefd);
  return rawClass;
}

function readableStreamOf(self: PyValue): RawStream {
  const stream = openStreamOf(self);
  if (!stream.readable) refuse('reading');
  return stream;
}

function readFile(file: OpenFile, count = -1n): PyValue {
  const bytes = file.handle.readBytes(count < 0n ? file.handle.byteLength : Number(count), file.position);
  const result = newBytes(bytes);
  file.position += bytes.length;
  return result;
}

// code-gauge-allow functionCognitiveComplexity -- Registers four short, independent methods.
// code-gauge-allow functionNcss -- Registers four short, independent methods.
function defineFileMethods(rawClass: PyClass): void {
  method(rawClass, 'write', 'one', 1, 1, (self, [data]) => {
    const bytes = requireBytesLike(data);
    const stream = openStreamOf(self);
    if (!stream.writable || !stream.file) return refuse('writing');
    const { file } = stream;
    if (file.appending) file.position = file.handle.byteLength;
    file.handle.seekBytes(file.position);
    file.handle.writeBytes(bytes);
    file.position += bytes.length;
    return BigInt(bytes.length);
  });
  method(rawClass, 'tell', 'takes', 0, 0, (self) => BigInt(seekableFileOf(self).position));
  method(rawClass, 'seek', 'takes', 1, 2, (self, [offset, whence]) => {
    const file = seekableFileOf(self);
    const origins = [0, file.position, file.handle.byteLength];
    const origin = origins[whence === undefined ? 0 : Number(toIndex(whence))];
    const position = Number(toIndex(offset)) + (origin ?? Number.NaN);
    if (!(position >= 0)) throw osError(22n);
    file.position = position;
    return BigInt(position);
  });
  method(rawClass, 'truncate', 'expected', 0, 1, (self, [size]) => {
    const stream = openStreamOf(self);
    if (!stream.writable || !stream.file) return refuse('writing');
    const length = size === undefined || size === None ? stream.file.position : Number(toIndex(size));
    if (length < 0) throw osError(22n);
    stream.file.handle.truncateBytes(length);
    return BigInt(length);
  });
}

function refuse(operation: 'reading' | 'writing'): never {
  const cls = currentRuntime().importModule('io').dict.get('UnsupportedOperation') as PyClass;
  throw new PyError(newException(cls, [`File not open for ${operation}`]));
}

function openRawFile(cls: PyClass, args: PyValue[], kwargs: Kwargs): PyValue {
  const [file, modeValue, closefd, opener] = clinicArgs(SPEC, args, kwargs);
  const mode = modeValue === undefined ? 'r' : stringValue(modeValue);
  if (mode === undefined)
    throw typeError(`FileIO() argument 'mode' must be str, not ${typeName(modeValue as PyValue)}`);
  if (opener !== undefined && opener !== None) throw new UnsupportedFeatureError('open() の opener');
  const runtime = currentRuntime();
  if (typeof file === 'bigint' || typeof file === 'boolean') {
    if (toIndex(file) !== 0n || mode.replace('b', '') !== 'r') {
      throw new UnsupportedFeatureError('ファイル記述子の番号で開くファイル');
    }
    const input = new PyOpaque(cls, '', standardInput(runtime, closefd === undefined || isTruthy(closefd)));
    ownDict(input)?.set('name', file);
    return input;
  }
  if (closefd !== undefined && !isTruthy(closefd)) throw valueError('Cannot use closefd=False with file name');
  const raw = new PyOpaque(cls, '', openFile(runtime, file as PyValue, mode));
  ownDict(raw)?.set('name', file as PyValue);
  return raw;
}

function openFile(runtime: Runtime, name: PyValue, mode: string): RawStream {
  const action = /[rwax]/.exec(mode)?.[0] ?? 'r';
  const updating = mode.includes('+');
  const readable = action === 'r' || updating;
  const writable = action !== 'r' || updating;
  const access: OpenMode = {
    create: action === 'r' ? 'never' : action === 'x' ? 'exclusive' : 'always',
    truncate: action === 'w',
    append: false,
  };
  const resolved = fspath(name);
  const path = filePathOf(resolved);
  const handle = fileSystemCall(
    () =>
      runtime.io.files.openHandle(path, {
        read: readable,
        write: writable ? access : undefined,
        allowDirectory: false,
      }) as FileHandle,
    resolved
  );
  const appending = action === 'a';
  const file: OpenFile = { handle, position: appending ? handle.byteLength : 0, appending };
  return {
    mode: { r: 'rb', w: 'wb', a: 'ab', x: 'xb' }[action] + (updating ? '+' : ''),
    closefd: true,
    readable,
    writable,
    isClosed: false,
    readInto: (destination) => {
      const bytes = handle.readBytes(destination.length, file.position);
      destination.set(bytes);
      file.position += bytes.length;
      return bytes.length;
    },
    file,
  };
}

const encoder = new TextEncoder();

export function standardInput(runtime: Runtime, closefd = false): RawStream {
  const { stdin } = runtime.io;
  let pending = new Uint8Array(0);
  return {
    mode: 'rb',
    closefd,
    readable: true,
    writable: false,
    get isClosed() {
      return stdin.isClosed;
    },
    set isClosed(value) {
      stdin.isClosed = value;
    },
    readInto: (destination) => {
      let written = Math.min(destination.length, pending.length);
      destination.set(pending.subarray(0, written));
      pending = pending.subarray(written);
      const { reader } = stdin;
      if (written === destination.length || reader.isAtEnd) return written;
      const result = encoder.encodeInto(reader.text.slice(reader.position), destination.subarray(written));
      reader.position += result.read;
      written += result.written;
      if (written === destination.length || reader.isAtEnd) return written;
      const character = String.fromCodePoint(reader.text.codePointAt(reader.position) as number);
      const bytes = encoder.encode(character);
      reader.position += character.length;
      const count = Math.min(destination.length - written, bytes.length);
      destination.set(bytes.subarray(0, count), written);
      pending = bytes.subarray(count);
      return written + count;
    },
  };
}

function openStreamOf(self: PyValue): RawStream {
  const stream = streamOf(self);
  if (stream.isClosed) throw valueError('I/O operation on closed file');
  return stream;
}

function seekableFileOf(self: PyValue): OpenFile {
  const { file } = openStreamOf(self);
  if (!file) throw new PyError(newException(exceptionClassNamed('OSError'), [29n, 'Illegal seek']));
  return file;
}

function fileRepr(self: PyValue): string {
  const { isClosed, mode, closefd } = streamOf(self);
  if (isClosed) return '<_io.FileIO [closed]>';
  const name = ownDict(self)?.get('name');
  const shown = name === undefined ? 'fd=0' : `name=${pyRepr(name)}`;
  return `<_io.FileIO ${shown} mode='${mode}' closefd=${closefd ? 'True' : 'False'}>`;
}
