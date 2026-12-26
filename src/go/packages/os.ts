import type { Entity, VarEntity } from '../entities';
import { newError } from '../errorValues';
import {
  addMethod,
  currentRuntime,
  definePackage,
  fn,
  libraryCell,
  namedType,
  nativeFunction,
  perRun,
  typeEntity,
} from '../native';
import { ProgramExit } from '../runtime';
import { nilPointerPanic } from '../runtimeErrors';
import { BASIC, ERROR_TYPE, pointerTo, sliceOf } from '../types';
import { Cell, GoStruct, Iface, Pointer, Slice, type Value } from '../values';
import { EOF, IO_READER, libraryVariable, sameError } from './io';
import { ERR_CLOSED, ERR_INVALID, OS_ERROR_MEMBERS, pathError } from './osErrors';
import { FILE_FUNCTIONS } from './osFiles';
import { bytesOf, callMethod, STRING, writeStderr, writeStdout } from './support';

const ERR_BAD_DESCRIPTOR = newError('bad file descriptor');

/** `*os.File`, of which this environment has the standard streams. */
const FILE = namedType('os', 'File', { kind: 'struct', fields: [] });
FILE.unsupported = new Set([
  'Chdir',
  'Chmod',
  'Chown',
  'ReadAt',
  'Readdir',
  'ReadDir',
  'Readdirnames',
  'Seek',
  'SetDeadline',
  'SetReadDeadline',
  'SetWriteDeadline',
  'Stat',
  'Sync',
  'SyscallConn',
  'Truncate',
  'WriteAt',
  'WriteTo',
]);

/** The state of a standard stream, whose descriptor its position in {@link STREAM_NAMES} gives. */
interface Stream {
  descriptor: number;
  closed: boolean;
}

const STREAM_NAMES = ['/dev/stdin', '/dev/stdout', '/dev/stderr'];

const streamOf = (receiver: Value): Stream | undefined =>
  receiver instanceof Pointer ? ((receiver.load() as GoStruct).native?.stream as Stream | undefined) : undefined;

/** `(*os.File).Write`, which writes to standard output or standard error. */
export function writeFile(receiver: Value, bytes: string): Value[] {
  const stream = streamOf(receiver);
  if (!stream) return [0n, ERR_INVALID];
  const path = STREAM_NAMES[stream.descriptor];
  if (stream.closed) return [0n, pathError('write', path, ERR_CLOSED)];
  if (stream.descriptor === 0) return [0n, pathError('write', path, ERR_BAD_DESCRIPTOR)];
  if (stream.descriptor === 1) writeStdout(bytes);
  else writeStderr(bytes);
  return [BigInt(bytes.length), undefined];
}

/** `(*os.File).Read`, which fills the buffer with what remains of standard input. */
function readFile(receiver: Value, buffer: Slice | undefined): Value[] {
  const stream = streamOf(receiver);
  if (!stream) return [0n, ERR_INVALID];
  const path = STREAM_NAMES[stream.descriptor];
  if (stream.closed) return [0n, pathError('read', path, ERR_CLOSED)];
  if (stream.descriptor !== 0) return [0n, pathError('read', path, ERR_BAD_DESCRIPTOR)];
  if (!buffer || buffer.length === 0) return [0n, undefined];
  const bytes = currentRuntime().io.stdin.readBytes(buffer.length);
  if (bytes.length === 0) return [0n, EOF];
  for (const [index, byte] of bytes.entries()) buffer.set(index, BigInt(byte));
  return [BigInt(bytes.length), undefined];
}

addMethod(
  FILE,
  'Read',
  fn([sliceOf(BASIC.uint8)], [BASIC.int, ERROR_TYPE]),
  (receiver, [buffer]) => readFile(receiver, buffer as Slice | undefined),
  true
);
addMethod(
  FILE,
  'Close',
  fn([], [ERROR_TYPE]),
  (receiver) => {
    const stream = streamOf(receiver);
    if (!stream) return ERR_INVALID;
    if (stream.closed) return pathError('close', STREAM_NAMES[stream.descriptor], ERR_CLOSED);
    stream.closed = true;
    return;
  },
  true
);

addMethod(
  FILE,
  'Write',
  fn([sliceOf(BASIC.uint8)], [BASIC.int, ERROR_TYPE]),
  (receiver, [bytes]) => writeFile(receiver, bytesOf(bytes)),
  true
);
addMethod(
  FILE,
  'WriteString',
  fn([BASIC.string], [BASIC.int, ERROR_TYPE]),
  (receiver, [text]) => writeFile(receiver, text as string),
  true
);

/** `ReadFrom`, which bufio.Writer and io.Copy prefer over buffering when the destination is a file. */
addMethod(
  FILE,
  'ReadFrom',
  fn([IO_READER], [BASIC.int64, ERROR_TYPE]),
  (receiver, [reader]) => {
    const size = 32 * 1024;
    currentRuntime().allocate(size);
    const buffer = new Slice(
      Array.from({ length: size }, (): Value => 0n),
      0,
      size,
      size
    );
    let total = 0n;
    for (;;) {
      currentRuntime().spend();
      const [count, readError] = callMethod(reader, 'Read', [buffer]) as [bigint, Value];
      if (count > 0n) {
        const [written, writeError] = writeFile(receiver, bytesOf(buffer).slice(0, Number(count))) as [bigint, Value];
        total += written;
        if (writeError !== undefined) return [total, writeError];
      }
      if (readError !== undefined) return [total, sameError(readError, EOF) ? undefined : readError];
    }
  },
  true
);

addMethod(
  FILE,
  'Name',
  fn([], [STRING]),
  (receiver) => {
    const stream = streamOf(receiver);
    if (!stream) nilPointerPanic();
    return STREAM_NAMES[stream.descriptor];
  },
  true
);
addMethod(
  FILE,
  'Fd',
  fn([], [BASIC.uintptr]),
  (receiver) => {
    const stream = streamOf(receiver);
    return !stream || stream.closed ? (1n << 64n) - 1n : BigInt(stream.descriptor);
  },
  true
);

export function currentStderr(): Value {
  return new Iface(pointerTo(FILE), libraryCell(STDERR).v);
}

function fileVariable(name: string, descriptor: number): VarEntity {
  return {
    kind: 'var',
    name,
    type: pointerTo(FILE),
    span: { row: 0, column: 0 },
    used: true,
    boxed: false,
    owner: undefined,
    slot: -1,
    library: perRun(() => new Pointer(new Cell(new GoStruct([], { stream: { descriptor, closed: false } })), 'v')),
  };
}

const STDIN = fileVariable('Stdin', 0);
const STDOUT = fileVariable('Stdout', 1);
const STDERR = fileVariable('Stderr', 2);

/** The current value of `os.Stdin`, which fmt's Scan functions read from, as an `io.Reader`. */
export function currentStdin(): Value {
  return new Iface(pointerTo(FILE), libraryCell(STDIN).v);
}

/** The current value of `os.Stdout`, which fmt's Print functions write to, as a program may assign it. */
export function currentStdout(): Value {
  return libraryCell(STDOUT).v;
}

/** The program runs without arguments, under the name that `go build` gives the binary of `main.go`. */
const ARGS = libraryVariable('Args', sliceOf(STRING), () => new Slice(['main'], 0, 1, 1)) as VarEntity;

/** The current `os.Args`, which flag parses, as a program may assign it. */
export function currentArgs(): Slice | undefined {
  return libraryCell(ARGS).v as Slice | undefined;
}

const members: Record<string, Entity> = {
  ...OS_ERROR_MEMBERS,
  ...FILE_FUNCTIONS,
  File: typeEntity(FILE),
  Stdin: STDIN,
  Stdout: STDOUT,
  Stderr: STDERR,
  Args: ARGS,
  Exit: nativeFunction('Exit', fn([BASIC.int], []), ([code]) => {
    throw new ProgramExit(Number(code as bigint));
  }),
};

export const OS_PACKAGE = definePackage('os', members, [
  'Open',
  'OpenFile',
  'Create',
  'Remove',
  'RemoveAll',
  'Mkdir',
  'MkdirAll',
  'ReadDir',
  'Getenv',
  'Setenv',
  'LookupEnv',
  'Environ',
  'Getwd',
  'Chdir',
  'Hostname',
  'Getpid',
  'Executable',
  'Stat',
  'Lstat',
  'Rename',
  'TempDir',
  'UserHomeDir',
  'FileInfo',
  'DirEntry',
  'Process',
  'StartProcess',
  'FindProcess',
  'Signal',
  'Interrupt',
  'Kill',
  'Pipe',
  'Truncate',
  'Chmod',
  'Chown',
  'Link',
  'Symlink',
  'Readlink',
  'DirFS',
  'CopyFS',
  'MkdirTemp',
  'CreateTemp',
  'Getuid',
  'Getgid',
  'ExpandEnv',
]);
