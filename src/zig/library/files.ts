import { FileSystemError, type FileSystemErrorCode } from '../../interpreter/programIo';
import { PANIC, panic } from '../arith';
import type { Frame } from '../runtime';
import { known, type NativeCall, runtime, type SemaApi, type TExpr } from '../semaBase';
import {
  type EnumType,
  errorSetOf,
  errorUnionOf,
  fnType,
  nativeErrorSetOf,
  optionalOf,
  pointerTo,
  sliceOf,
  type StructType,
  type Type,
  U8,
  USIZE,
  VOID,
} from '../types';
import { ErrorValue, NULL, type Pointer, Slice, type Value, ZStruct } from '../values';
import { allocatingWriter, freeWriter, ownWriterSlice } from './allocatingWriter';
import { allocatorState, ERROR_OUT_OF_MEMORY } from './heap';
import {
  addMembers,
  compileArgs,
  expectArgs,
  fnMember,
  type Member,
  nativeStruct,
  receiverAddress,
  typeMember,
} from './native';
import { writeTo } from './writer';

/**
 * `std.Io`'s Reader and Limit, for reading standard input and files from the run's virtual file system.
 */

// std.Io.Limit --------------------------------------------------------------------------------------------------------

export const UNLIMITED = (1n << 64n) - 1n;

/** `std.Io.Limit`, a count of bytes or `.unlimited`. */
export const LIMIT: EnumType = {
  kind: 'enum',
  namespace: { name: 'Io.Limit', decls: new Map() },
  tagType: USIZE,
  fields: [
    { name: 'nothing', value: 0n },
    { name: 'unlimited', value: UNLIMITED },
  ],
  exhaustive: false,
};

addMembers(LIMIT, {
  limited: fnMember(
    'std.Io.Limit.limited',
    (sema, call) => {
      const [count] = compileArgs(sema, expectArgs(sema, call, 1, 'std.Io.Limit.limited'), [USIZE]);
      return count.known ? known(LIMIT, count.value, call.span) : { ...count, type: LIMIT };
    },
    () => ({ type: fnType([USIZE], LIMIT) })
  ),
});

export function limitOf(value: Value): number {
  const limit = value as bigint;
  return limit >= BigInt(Number.MAX_SAFE_INTEGER) ? Number.MAX_SAFE_INTEGER : Number(limit);
}

// std.Io.Reader -------------------------------------------------------------------------------------------------------

/**
 * `std.Io.Reader` holds the caller's buffer, its file descriptor, and the reader's positions in the file and buffer.
 */
export const READER: StructType = nativeStruct('Io.Reader', {}, [], {
  kind: 'reader',
  args: [],
  storageSlots: 5,
  byteSize: 40,
});

/** `std.Io.File.Reader`, whose `interface` field is the `std.Io.Reader` to read through. */
export const FILE_READER: StructType = nativeStruct(
  'Io.File.Reader',
  {},
  [{ name: 'interface', type: READER, hasDefault: false }],
  {
    kind: 'fileReader',
    args: [],
    storageSlots: 0,
    byteSize: 72,
  }
);

export function readerValue(buffer: Slice, descriptor: number, streaming: boolean): ZStruct {
  return new ZStruct([buffer, descriptor, streaming ? undefined : 0, 0, 0]);
}

const READ_ERROR = errorSetOf(['ReadFailed', 'EndOfStream']);
const DELIMITER_ERROR = errorSetOf(['ReadFailed', 'EndOfStream', 'StreamTooLong']);
export const LIMITED_ALLOC_ERROR = nativeErrorSetOf(['ReadFailed', 'OutOfMemory', 'StreamTooLong']);
export const SLICE = sliceOf(U8, false);

/** A failure of a reader, which its method returns as the Zig error of that name. */
class ReadError extends Error {
  constructor(readonly error: string) {
    super(error);
    this.name = 'ReadError';
  }
}

type ReaderMode = 'inclusive' | 'exclusive' | 'consume';
type ReaderSlots = [buffer: Slice, descriptor: number, position: number | undefined, seek: number, end: number];

function delimitedPiece(frame: Frame, reader: ZStruct, delimiter: number, mode: ReaderMode): Slice | undefined {
  const slots = reader.slots as ReaderSlots;
  const [buffer, descriptor, position, seek, end] = slots;
  const match = findDelimiter(frame, buffer, delimiter, seek, end);
  if (match !== undefined) return takePiece(slots, match, mode, true);
  const remaining = end - seek;
  if (remaining === buffer.length) throw new ReadError('StreamTooLong');
  const bytes = readInput(frame, descriptor, buffer.length - remaining, position);
  if (bytes.length === 0) return takePiece(slots, end, mode, false);

  frame.runtime.spend(remaining + bytes.length);
  for (let index = 0; index < remaining; index++) buffer.set(index, buffer.get(seek + index));
  for (const [index, byte] of bytes.entries()) buffer.set(remaining + index, BigInt(byte));
  const filled = remaining + bytes.length;
  if (position !== undefined) slots[2] = position + bytes.length;
  slots[3] = 0;
  slots[4] = filled;
  const next = bytes.indexOf(delimiter);
  if (next !== -1) return takePiece(slots, remaining + next, mode, true);
  if (filled === buffer.length) throw new ReadError('StreamTooLong');
  return takePiece(slots, filled, mode, false);
}

function findDelimiter(frame: Frame, buffer: Slice, delimiter: number, seek: number, end: number): number | undefined {
  const byte = BigInt(delimiter);
  for (let index = seek; index < end; index++) {
    frame.runtime.spend();
    if (buffer.get(index) === byte) return index;
  }
  return undefined;
}

function readInput(frame: Frame, fd: number, count: number, position: number | undefined): Uint8Array {
  const bytes = frame.runtime.readInput(fd, count, position);
  if (!bytes) throw new ReadError('ReadFailed');
  return bytes;
}

function takePiece(slots: ReaderSlots, end: number, mode: ReaderMode, found: boolean): Slice | undefined {
  const buffer = slots[0];
  const seek = slots[3];
  if (!found && (mode === 'inclusive' || seek === end)) return undefined;
  slots[3] = end + Number(found && mode !== 'exclusive');
  return new Slice(buffer.target, buffer.start + seek, end - seek + Number(mode === 'inclusive'));
}

/** A delimiter method of `std.Io.Reader`, which reads through the reader its receiver points to. */
function delimiterMethod(
  name: string,
  result: Type,
  read: (frame: Frame, reader: ZStruct, delimiter: number) => Value
): () => Member {
  return receiverMethod(
    `Reader.${name}`,
    pointerTo(READER, false),
    (sema, call) => receiverAddress(sema, call, READER),
    [U8],
    result,
    (frame, target, [delimiter]) => read(frame, (target as Pointer).load() as ZStruct, Number(delimiter as bigint))
  );
}

addMembers(READER, {
  Error: typeMember(() => READ_ERROR),
  DelimiterError: typeMember(() => DELIMITER_ERROR),
  LimitedAllocError: typeMember(() => LIMITED_ALLOC_ERROR),
  toss: receiverMethod(
    'Reader.toss',
    pointerTo(READER, false),
    (sema, call) => receiverAddress(sema, call, READER),
    [USIZE],
    VOID,
    (_frame, target, [count]) => {
      const slots = ((target as Pointer).load() as ZStruct).slots as ReaderSlots;
      const next = BigInt(slots[3]) + (count as bigint);
      if (next > UNLIMITED) panic(PANIC.overflow);
      if (next > BigInt(slots[4])) panic(PANIC.unreachable);
      slots[3] = Number(next);
      return;
    }
  ),
  takeDelimiterExclusive: delimiterMethod(
    'takeDelimiterExclusive',
    errorUnionOf(DELIMITER_ERROR, SLICE),
    (frame, reader, delimiter) => delimitedPiece(frame, reader, delimiter, 'exclusive') ?? ErrorValue.of('EndOfStream')
  ),
  takeDelimiterInclusive: delimiterMethod(
    'takeDelimiterInclusive',
    errorUnionOf(DELIMITER_ERROR, SLICE),
    (frame, reader, delimiter) => delimitedPiece(frame, reader, delimiter, 'inclusive') ?? ErrorValue.of('EndOfStream')
  ),
  takeDelimiter: delimiterMethod(
    'takeDelimiter',
    errorUnionOf(errorSetOf(['ReadFailed', 'StreamTooLong']), optionalOf(SLICE)),
    (frame, reader, delimiter) => delimitedPiece(frame, reader, delimiter, 'consume') ?? NULL
  ),
});

/** Bytes in memory that the allocator gives, as the caller then owns. */
export function ownBytes(frame: Frame, allocatorValue: Value, bytes: readonly number[]): Value {
  const allocator = allocatorState(allocatorValue);
  const writer = allocatingWriter(frame, allocator, bytes.length);
  if (!writer) return ERROR_OUT_OF_MEMORY;
  const written = writeTo(frame, writer, bytes);
  if (written instanceof ErrorValue) {
    freeWriter(allocator, writer);
    return ERROR_OUT_OF_MEMORY;
  }
  return ownWriterSlice(frame, allocator, writer);
}

/** The errors that the virtual file system's failures give. */
export const FILE_SYSTEM_ERROR_NAMES: Record<FileSystemErrorCode, string> = {
  ENOENT: 'FileNotFound',
  EEXIST: 'PathAlreadyExists',
  EISDIR: 'IsDir',
  ENOTDIR: 'NotDir',
  ENOTEMPTY: 'DirNotEmpty',
  EINVAL: 'BadPathName',
};

/**
 * A method of a native library type: it compiles the receiver and the arguments to the parameter types and runs `run`
 * with their values, failing with the Zig error that a file system or reader failure gives.
 */
export function receiverMethod(
  name: string,
  receiverType: Type,
  receiver: (sema: SemaApi, call: NativeCall) => TExpr,
  params: readonly Type[] | (() => readonly Type[]),
  result: Type,
  run: (frame: Frame, receiver: Value, values: Value[]) => Value
): () => Member {
  const paramTypes = typeof params === 'function' ? params : () => params;
  return fnMember(
    name,
    (sema, call) => {
      const evaluators = [
        receiver(sema, call),
        ...compileArgs(sema, expectArgs(sema, call, paramTypes().length, name), paramTypes()),
      ].map((arg) => arg.eval);
      return runtime(
        result,
        (frame) => {
          const [target, ...values] = evaluators.map((evaluate) => evaluate(frame));
          frame.runtime.spend();
          return attempt(() => run(frame, target, values));
        },
        call.span
      );
    },
    () => ({ type: fnType([receiverType, ...paramTypes()], result), receiver: true })
  );
}

/** Runs a file system operation, giving the Zig error that a failure of it returns. */
export function attempt(run: () => Value): Value {
  try {
    return run();
  } catch (error) {
    if (error instanceof FileSystemError) return ErrorValue.of(FILE_SYSTEM_ERROR_NAMES[error.code]);
    if (error instanceof ReadError) return ErrorValue.of(error.error);
    throw error;
  }
}

let ioType: Type | undefined;

export function IO_TYPE(): Type {
  if (!ioType) throw new Error('std.Io is not configured');
  return ioType;
}

/** Records the `std.Io` type, which the native members take as their `io` argument. */
export function configureIo(io: Type): void {
  ioType = io;
}
