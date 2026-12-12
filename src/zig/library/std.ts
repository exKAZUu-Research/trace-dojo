import { panic } from '../arith';
import type { Span } from '../ast';
import { bytesToText, CONST_U8 } from '../builtins';
import { rejectRuntimeEffect } from '../comptimeMemory';
import { known, type NativeCall, runtime, type SemaApi, type TExpr } from '../semaBase';
import {
  BOOL,
  CONST_U8_SLICE,
  errorSetOf,
  errorUnionOf,
  fnType,
  intType,
  NORETURN,
  pointerTo,
  sliceOf,
  type StructType,
  TYPE,
  type Type,
  U8,
  U64,
  USIZE,
  VOID,
} from '../types';
import { decodeUtf8 } from '../utf8';
import { ErrorValue, NativeHandle, Pointer, type Slice, type Value, ZArray, ZStruct } from '../values';
import { addDirMembers, DIR, FILE_KIND, FILE_STAT, fileDescriptor } from './dir';
import { configureIo, FILE_READER, LIMIT, READER, readerValue } from './files';
import { ALLOCATOR, allocatorMembers, ARENA_ALLOCATOR, arenaValue, heapNamespace } from './heap';
import { asyncMember, CANCELABLE, CONCURRENT_ERROR, futureType, GROUP } from './ioAsync';
import { FILE_OPEN_ERROR, FILE_STAT_ERROR, fileSystemErrorSet } from './ioErrors';
import {
  addMembers,
  compileArgs,
  concreteFnMember,
  expectArgs,
  fnMember,
  handle,
  type Member,
  nativeCall,
  nativeStateCall,
  nativeStruct,
  receiverAddress,
  typeMember,
  unavailableMember,
} from './native';
import { compilePrint, printInto } from './print';
import { testingNamespace } from './testing';
import {
  bufferedBytes,
  bufferedSlice,
  flushWriter,
  temporaryWriter,
  writeByteTo,
  WRITER,
  writerBytes,
  writeRepeated,
  type WriterState,
  writerState,
  writerValue,
  WriterWriteError,
  writeSlice,
  writeTo,
} from './writer';

/** `@import("std")`: the standard library's namespace, whose members resolve on first use. */
export function importStd(langNamespace: () => StructType): StructType {
  return nativeStruct('std', {
    debug: typeMember(() => DEBUG),
    Io: typeMember(() => IO),
    process: typeMember(() => PROCESS),
    heap: typeMember(() => heapNamespace()),
    mem: typeMember(() => lazyNamespace('mem')),
    fmt: typeMember(() => lazyNamespace('fmt')),
    ascii: typeMember(() => lazyNamespace('ascii')),
    math: typeMember(() => lazyNamespace('math')),
    sort: typeMember(() => lazyNamespace('sort')),
    unicode: typeMember(() => lazyNamespace('unicode')),
    meta: typeMember(() => lazyNamespace('meta')),
    enums: typeMember(() => lazyNamespace('enums')),
    Random: typeMember(() => lazyNamespace('Random')),
    lang: typeMember(langNamespace),
    builtin: typeMember(langNamespace),
    testing: typeMember(() => testingNamespace()),
    ArrayList: lazyMember('ArrayList'),
    ArrayListUnmanaged: lazyMember('ArrayList'),
    AutoHashMap: lazyMember('AutoHashMap'),
    AutoHashMapUnmanaged: lazyMember('AutoHashMapUnmanaged'),
    StringHashMap: lazyMember('StringHashMap'),
    StringHashMapUnmanaged: lazyMember('StringHashMapUnmanaged'),
    AutoArrayHashMapUnmanaged: lazyMember('AutoArrayHashMapUnmanaged'),
    StringArrayHashMapUnmanaged: lazyMember('StringArrayHashMapUnmanaged'),
    array_hash_map: lazyMember('array_hash_map'),
    PriorityQueue: lazyMember('PriorityQueue'),
    DoublyLinkedList: lazyMember('DoublyLinkedList'),
    SinglyLinkedList: lazyMember('SinglyLinkedList'),
    ...unavailableMembers({
      Thread: 'スレッド（std.Thread）',
      atomic: 'アトミック操作（std.atomic）',
      fs: 'std.fs（ファイルの読み書きには std.Io.Dir を使ってください）',
      http: 'ネットワーク（std.http）',
      os: 'OS の機能（std.os）',
      posix: 'OS の機能（std.posix）',
      c: 'C との連携（std.c）',
      Build: 'std.Build',
      time: '時刻（std.time）',
      json: 'JSON（std.json）',
      crypto: '暗号（std.crypto）',
      compress: '圧縮（std.compress）',
      zig: 'std.zig',
      start: 'std.start',
      log: 'ログ（std.log）',
      Target: 'std.Target',
      Progress: 'std.Progress',
    }),
  });
}

/** Members that exist in Zig's library but that this grader rejects, with what learners call them. */
function unavailableMembers(members: Record<string, string>): Record<string, () => Member> {
  return Object.fromEntries(Object.entries(members).map(([name, what]) => [name, unavailableMember(what)]));
}

/** Library modules that load on first use, to keep the grader's startup light. */
const LAZY = new Map<string, () => Member>();

export function registerLazy(name: string, resolve: () => Member): void {
  LAZY.set(name, resolve);
}

function lazyNamespace(name: string): Type {
  const resolve = LAZY.get(name);
  if (!resolve) throw new Error(`std.${name} is not registered`);
  return resolve().value as Type;
}

function lazyMember(name: string): () => Member {
  return () => {
    const resolve = LAZY.get(name);
    if (!resolve) throw new Error(`std.${name} is not registered`);
    return resolve();
  };
}

// std.debug -----------------------------------------------------------------------------------------------------------

const DEBUG = nativeStruct('std.debug', {
  print: fnMember('std.debug.print', (sema, call) => {
    const [format, args] = expectArgs(sema, call, 2, 'std.debug.print');
    const print = compilePrint(sema, format, args, call.span);
    if (typeof print !== 'function') return print;
    return runtime(
      VOID,
      (frame) => {
        frame.runtime.spend();
        const state = temporaryWriter(frame, 2, 64, 0n);
        state.flushAfterFormat = true;
        try {
          print(frame, state);
        } catch (error) {
          if (!(error instanceof WriterWriteError)) throw error;
        } finally {
          flushWriter(frame, state);
        }
        return;
      },
      call.span
    );
  }),
  assert: concreteFnMember('std.debug.assert', [BOOL], VOID, ([value]) => {
    if (value !== true) panic('reached unreachable code');
    return;
  }),
  panic: fnMember('std.debug.panic', (sema, call) => {
    const [format, args] = expectArgs(sema, call, 2, 'std.debug.panic');
    const print = compilePrint(sema, format, args, call.span);
    if (typeof print !== 'function') return print;
    return runtime(
      { kind: 'noreturn' },
      (frame) => {
        const state = temporaryWriter(frame, undefined, 0x10_00, 0xaan);
        try {
          print(frame, state);
        } catch (error) {
          if (error instanceof WriterWriteError)
            return panic(decodeUtf8(writerBytes(frame, state.buffer)) + '(msg truncated)');
          throw error;
        }
        return panic(decodeUtf8(bufferedBytes(frame, state)));
      },
      call.span
    );
  }),
});

// std.Io --------------------------------------------------------------------------------------------------------------

/** `std.Io`, whose values (`init.io`) the program passes to I/O functions. */
export const IO: StructType = nativeStruct('Io', {}, [], { kind: 'io', args: [], storageSlots: 1, byteSize: 16 });

const FILE: StructType = nativeStruct('Io.File', {}, [], {
  kind: 'file',
  args: [],
  storageSlots: 1,
  byteSize: 8,
  byteAlignment: 4,
});

const FILE_WRITE_ERROR = fileSystemErrorSet([
  'AccessDenied',
  'BrokenPipe',
  'Canceled',
  'DeviceBusy',
  'DiskQuota',
  'FileBusy',
  'FileTooBig',
  'InputOutput',
  'LockViolation',
  'NoDevice',
  'NoSpaceLeft',
  'NotOpenForWriting',
  'PermissionDenied',
  'SystemResources',
  'Unexpected',
  'WouldBlock',
]);

/** `std.Io.File.Writer`, whose `interface` field is the `std.Io.Writer` to write through. */
const FILE_WRITER: StructType = nativeStruct(
  'Io.File.Writer',
  { Error: typeMember(() => FILE_WRITE_ERROR) },
  [{ name: 'interface', type: WRITER, hasDefault: false }],
  { kind: 'fileWriter', args: [], storageSlots: 0, byteSize: 72 }
);

const WRITE_ERROR = errorSetOf(['WriteFailed']);

configureIo(IO);
addIoMembers();
addDirMembers(IO, FILE, FILE_WRITE_ERROR);

// code-gauge-allow functionNcss -- Declares the members of one library namespace, each a short closure.
function addIoMembers(): void {
  addMembers(IO, {
    File: typeMember(() => FILE),
    Writer: typeMember(() => WRITER),

    net: unavailableMember('ネットワーク（std.Io.net）'),
    Clock: unavailableMember('時刻（std.Io.Clock）'),
  });
  addMembers(FILE, {
    stdout: fnMember(
      'std.Io.File.stdout',
      (sema, call) => {
        expectArgs(sema, call, 0, 'std.Io.File.stdout');
        return known(FILE, handle('file', { fd: 1 }), call.span);
      },
      () => ({ type: fnType([], FILE) })
    ),
    stderr: fnMember(
      'std.Io.File.stderr',
      (sema, call) => {
        expectArgs(sema, call, 0, 'std.Io.File.stderr');
        return known(FILE, handle('file', { fd: 2 }), call.span);
      },
      () => ({ type: fnType([], FILE) })
    ),
    stdin: fnMember(
      'std.Io.File.stdin',
      (sema, call) => {
        expectArgs(sema, call, 0, 'std.Io.File.stdin');
        return known(FILE, handle('file', { fd: 0 }), call.span);
      },
      () => ({ type: fnType([], FILE) })
    ),
    reader: fnMember(
      'File.reader',
      (sema, call) => fileReader(sema, call, false),
      () => ({ type: fnType([FILE, IO, sliceOf(U8, false)], FILE_READER), receiver: true })
    ),
    readerStreaming: fnMember(
      'File.readerStreaming',
      (sema, call) => fileReader(sema, call, true),
      () => ({ type: fnType([FILE, IO, sliceOf(U8, false)], FILE_READER), receiver: true })
    ),
    close: fnMember(
      'File.close',
      (sema, call) => {
        const file = fileOf(sema, call);
        const [io] = compileArgs(sema, expectArgs(sema, call, 1, 'close'), [IO]);
        return runtime(
          VOID,
          (frame) => {
            const fd = fileDescriptor(file.eval(frame));
            io.eval(frame);
            frame.runtime.closeDescriptor(fd);
          },
          call.span
        );
      },
      () => ({ type: fnType([FILE, IO], VOID), receiver: true })
    ),
    length: fnMember(
      'File.length',
      (sema, call) => {
        const file = fileOf(sema, call);
        const [io] = compileArgs(sema, expectArgs(sema, call, 1, 'length'), [IO]);
        return runtime(
          errorUnionOf(FILE_STAT_ERROR, U64),
          (frame) => {
            const fd = fileDescriptor(file.eval(frame));
            io.eval(frame);
            return frame.runtime.fileLength(fd);
          },
          call.span
        );
      },
      () => ({ type: fnType([FILE, IO], errorUnionOf(FILE_STAT_ERROR, U64)), receiver: true })
    ),
    Writer: typeMember(() => FILE_WRITER),
    writer: fnMember(
      'File.writer',
      (sema, call) => fileWriter(sema, call, false),
      () => ({ type: fnType([FILE, IO, sliceOf(U8, false)], FILE_WRITER), receiver: true })
    ),
    writerStreaming: fnMember(
      'File.writerStreaming',
      (sema, call) => fileWriter(sema, call, true),
      () => ({ type: fnType([FILE, IO, sliceOf(U8, false)], FILE_WRITER), receiver: true })
    ),
    writeStreamingAll: fnMember(
      'File.writeStreamingAll',
      (sema, call) => {
        const receiver = fileOf(sema, call);
        const [io, bytes] = compileArgs(sema, expectArgs(sema, call, 2, 'writeStreamingAll'), [IO, CONST_U8_SLICE]);
        const evaluate = receiver.eval;
        return runtime(
          errorUnionOf(FILE_WRITE_ERROR, VOID),
          (frame) => {
            const file = evaluate(frame) as NativeHandle;
            io.eval(frame);
            const value = bytes.eval(frame);
            const written = frame.runtime.writeOutput(file.state.fd as number, writerBytes(frame, value as Slice));
            return written === undefined ? ErrorValue.of('NotOpenForWriting') : undefined;
          },
          call.span
        );
      },
      () => ({ type: fnType([FILE, IO, CONST_U8_SLICE], errorUnionOf(FILE_WRITE_ERROR, VOID)), receiver: true })
    ),
  });
  addMembers(IO, {
    Reader: typeMember(() => READER),
    Dir: typeMember(() => DIR),
    Limit: typeMember(() => LIMIT),
    Group: typeMember(() => GROUP),
    Cancelable: typeMember(() => CANCELABLE),
    ConcurrentError: typeMember(() => CONCURRENT_ERROR),
    Future: fnMember('std.Io.Future', (sema, call) => {
      const [result] = expectArgs(sema, call, 1, 'std.Io.Future');
      return known(TYPE, futureType(sema.compileType(result)), call.span);
    }),
    async: asyncMember('async'),
    concurrent: asyncMember('concurrent'),
  });
  addMembers(FILE, {
    Reader: typeMember(() => FILE_READER),
    OpenError: typeMember(() => FILE_OPEN_ERROR),
    StatError: typeMember(() => FILE_STAT_ERROR),
    LengthError: typeMember(() => FILE_STAT_ERROR),
    Kind: typeMember(() => FILE_KIND),
    Stat: typeMember(() => FILE_STAT),
  });
  addWriterMembers();
}

// code-gauge-allow functionNcss -- Defines the methods of one library type, each a short closure over its state.
// code-gauge-allow functionCognitiveComplexity -- Each writer method owns its state checks and error conversion.
function addWriterMembers(): void {
  addMembers(WRITER, {
    Error: typeMember(() => WRITE_ERROR),
    print: fnMember('Writer.print', (sema, call) => {
      const [format, args] = expectArgs(sema, call, 2, 'print');
      const writer = writerOf(sema, call);
      const print = compilePrint(sema, format, args, call.span);
      if (typeof print !== 'function')
        return sema.completeWithTerminalOperand(call.span, call.receiver ? [call.receiver] : [], print);
      return nativeStateCall(errorUnionOf(WRITE_ERROR, VOID), [], call.span, writer, (state, _, frame) =>
        printInto(frame, state, print)
      );
    }),
    writeAll: fnMember(
      'Writer.writeAll',
      (sema, call) => {
        const writer = writerOf(sema, call);
        const [bytes] = compileArgs(sema, expectArgs(sema, call, 1, 'writeAll'), [CONST_U8_SLICE]);
        return nativeStateCall(errorUnionOf(WRITE_ERROR, VOID), [bytes], call.span, writer, (state, [value], frame) => {
          const data = value as Slice;
          return data.lengthValue === 0n ? undefined : writeSlice(frame, state, data);
        });
      },
      () => ({
        type: fnType([pointerTo(WRITER, false), CONST_U8_SLICE], errorUnionOf(WRITE_ERROR, VOID)),
        receiver: true,
      })
    ),
    writeByte: fnMember(
      'Writer.writeByte',
      (sema, call) => {
        const writer = writerOf(sema, call);
        const [byte] = compileArgs(sema, expectArgs(sema, call, 1, 'writeByte'), [U8]);
        return nativeStateCall(errorUnionOf(WRITE_ERROR, VOID), [byte], call.span, writer, (state, [value], frame) =>
          writeByteTo(frame, state, Number(value as bigint))
        );
      },
      () => ({ type: fnType([pointerTo(WRITER, false), U8], errorUnionOf(WRITE_ERROR, VOID)), receiver: true })
    ),
    splatByteAll: fnMember(
      'Writer.splatByteAll',
      (sema, call) => {
        const writer = writerOf(sema, call);
        const [byte, count] = compileArgs(sema, expectArgs(sema, call, 2, 'splatByteAll'), [U8, USIZE]);
        return nativeStateCall(
          errorUnionOf(WRITE_ERROR, VOID),
          [byte, count],
          call.span,
          writer,
          (state, [byte, count], frame) =>
            (count as bigint) === 0n
              ? undefined
              : writeRepeated(frame, state, [Number(byte as bigint)], count as bigint)
        );
      },
      () => ({ type: fnType([pointerTo(WRITER, false), U8, USIZE], errorUnionOf(WRITE_ERROR, VOID)), receiver: true })
    ),
    write: fnMember(
      'Writer.write',
      (sema, call) => {
        const writer = writerOf(sema, call);
        const args = compileArgs(sema, expectArgs(sema, call, 1, 'write'), [CONST_U8_SLICE]);
        return nativeStateCall(errorUnionOf(WRITE_ERROR, USIZE), args, call.span, writer, (state, [value], frame) => {
          const data = value as Slice;
          return writeSlice(frame, state, data) ?? data.lengthValue;
        });
      },
      () => ({
        type: fnType([pointerTo(WRITER, false), CONST_U8_SLICE], errorUnionOf(WRITE_ERROR, USIZE)),
        receiver: true,
      })
    ),
    splatBytesAll: fnMember(
      'Writer.splatBytesAll',
      (sema, call) => {
        const writer = writerOf(sema, call);
        const args = compileArgs(sema, expectArgs(sema, call, 2, 'splatBytesAll'), [CONST_U8_SLICE, USIZE]);
        return nativeStateCall(
          errorUnionOf(WRITE_ERROR, VOID),
          args,
          call.span,
          writer,
          (state, [bytes, count], frame) => writeRepeated(frame, state, bytes as Slice, count as bigint)
        );
      },
      () => ({
        type: fnType([pointerTo(WRITER, false), CONST_U8_SLICE, USIZE], errorUnionOf(WRITE_ERROR, VOID)),
        receiver: true,
      })
    ),
    printUnicodeCodepoint: fnMember(
      'Writer.printUnicodeCodepoint',
      (sema, call) => {
        const writer = writerOf(sema, call);
        const args = compileArgs(sema, expectArgs(sema, call, 1, 'printUnicodeCodepoint'), [intType(false, 21)]);
        return nativeStateCall(errorUnionOf(WRITE_ERROR, VOID), args, call.span, writer, (state, [point], frame) => {
          const value = Number(point as bigint);
          const valid = value <= 0x10_ff_ff && !(value >= 0xd8_00 && value <= 0xdf_ff);
          return writeTo(frame, state, [...new TextEncoder().encode(String.fromCodePoint(valid ? value : 0xff_fd))]);
        });
      },
      () => ({
        type: fnType([pointerTo(WRITER, false), intType(false, 21)], errorUnionOf(WRITE_ERROR, VOID)),
        receiver: true,
      })
    ),
    flush: fnMember(
      'Writer.flush',
      (sema, call) => {
        const writer = writerOf(sema, call);
        expectArgs(sema, call, 0, 'flush');
        return runtime(errorUnionOf(WRITE_ERROR, VOID), (frame) => flushWriter(frame, writer(frame)), call.span);
      },
      () => ({ type: fnType([pointerTo(WRITER, false)], errorUnionOf(WRITE_ERROR, VOID)), receiver: true })
    ),
    fixed: fnMember(
      'std.Io.Writer.fixed',
      (sema, call) => {
        const [buffer] = compileArgs(sema, expectArgs(sema, call, 1, 'std.Io.Writer.fixed'), [sliceOf(U8, false)]);
        const evaluate = buffer.eval;
        return runtime(
          WRITER,
          (frame) => {
            const slice = evaluate(frame) as Slice;
            return writerValue({
              fd: undefined,
              buffer: slice,
              end: 0,
              capacity: slice.length,
            } satisfies WriterState);
          },
          call.span
        );
      },
      () => ({ type: fnType([sliceOf(U8, false)], WRITER) })
    ),
    buffered: fnMember(
      'Writer.buffered',
      (sema, call) => {
        expectArgs(sema, call, 0, 'Writer.buffered');
        const writer = writerOf(sema, call, false);
        return runtime(sliceOf(U8, false), (frame) => bufferedSlice(writer(frame)), call.span);
      },
      () => ({ type: fnType([pointerTo(WRITER, true)], sliceOf(U8, false)), receiver: true })
    ),
  });
}

function fileOf(sema: SemaApi, call: NativeCall): TExpr {
  const receiver = call.receiver;
  if (!receiver || (receiver.type !== FILE && !(receiver.type.kind === 'pointer' && receiver.type.child === FILE))) {
    return sema.error(call.span, 'std.Io.File の値に対して呼び出してください。');
  }
  if (receiver.type === FILE) return receiver;
  const evaluate = receiver.eval;
  return runtime(FILE, (frame) => (evaluate(frame) as Pointer).load(), receiver.span);
}

/** `file.reader(io, &buffer)`: a File.Reader whose interface reads into the buffer. */
function fileReader(sema: SemaApi, call: NativeCall, streaming: boolean): TExpr {
  const file = fileOf(sema, call);
  const [, buffer] = expectArgs(sema, call, 2, 'reader');
  const [io] = compileArgs(sema, [call.args[0]], [IO]);
  const slice = sema.coerce(sema.compile(buffer, sliceOf(U8, false)), sliceOf(U8, false), buffer);
  const evaluateFile = file.eval;
  const evaluateBuffer = slice.eval;
  return runtime(
    FILE_READER,
    (frame) => {
      const descriptor = fileDescriptor(evaluateFile(frame));
      io.eval(frame);
      return new ZStruct([readerValue(evaluateBuffer(frame) as Slice, descriptor, streaming)]);
    },
    call.span
  );
}

/** `file.writer(io, &buffer)`: a File.Writer whose interface buffers up to the buffer's length. */
function fileWriter(sema: SemaApi, call: NativeCall, streaming: boolean): TExpr {
  const file = fileOf(sema, call);
  const [, buffer] = expectArgs(sema, call, 2, 'writer');
  const [io] = compileArgs(sema, [call.args[0]], [IO]);
  const compiledBuffer = sema.compile(buffer, sliceOf(U8, false));
  const slice = sema.coerce(compiledBuffer, sliceOf(U8, false), buffer);
  const evaluateFile = file.eval;
  const evaluateBuffer = slice.eval;
  return runtime(
    FILE_WRITER,
    (frame) => {
      const target = evaluateFile(frame) as NativeHandle;
      io.eval(frame);
      const buffer = evaluateBuffer(frame) as Slice;
      const capacity = buffer.length;
      const state: WriterState = {
        fd: target.state.fd as number,
        buffer,
        end: 0,
        capacity,
        filePosition: streaming ? undefined : 0,
      };
      return new ZStruct([writerValue(state)]);
    },
    call.span
  );
}

function writerOf(
  sema: SemaApi,
  call: NativeCall,
  mutable = true
): (frame: Parameters<TExpr['eval']>[0]) => WriterState {
  const pointer = receiverAddress(sema, call, WRITER, mutable);
  const evaluate = pointer.eval;
  return (frame) => {
    const pointer = evaluate(frame) as Pointer;
    return writerState(pointer.load(), pointer);
  };
}

// std.process ---------------------------------------------------------------------------------------------------------

/** `std.process.Init`, which `main` may take to get `io` and the allocators. */
export const PROCESS_INIT: StructType = nativeStruct(
  'process.Init',
  {},
  [
    { name: 'io', type: IO, hasDefault: false },
    { name: 'gpa', type: ALLOCATOR, hasDefault: false },
    {
      name: 'arena',
      type: pointerTo(ARENA_ALLOCATOR, false),
      hasDefault: false,
    },
  ],
  { kind: 'processInit', args: [], storageSlots: 0, byteSize: 80 }
);

const PROCESS = nativeStruct('std.process', {
  Init: typeMember(() => PROCESS_INIT),
  exit: fnMember(
    'std.process.exit',
    (sema, call) => {
      const [code] = compileArgs(sema, expectArgs(sema, call, 1, 'std.process.exit'), [U8]);
      return nativeCall({ kind: 'noreturn' }, [code], call.span, ([value]) => {
        rejectRuntimeEffect();
        throw new ExitSignal(Number(value as bigint));
      });
    },
    () => ({ type: fnType([U8], NORETURN) })
  ),
  ...unavailableMembers({
    Child: '外部のプロセス（std.process.Child）',
    Environ: '環境変数（std.process.Environ）',
  }),
});

/** Ends the program as `std.process.exit` does. */
export class ExitSignal extends Error {
  constructor(readonly code: number) {
    super(`exit ${code}`);
    this.name = 'ExitSignal';
  }
}

/** The `std.process.Init` that `main(init: std.process.Init)` receives. */
export function processInit(): Value {
  const gpa = handle('allocator', { name: 'gpa', live: 0 });
  return new ZStruct([handle('io', {}), gpa, new Pointer({ slots: [arenaValue(gpa)] }, 0)]);
}

export { allocatorMembers, BOOL, bytesToText, CONST_U8, NativeHandle, TYPE, ZArray };

export function unavailable(sema: SemaApi, span: Span, what: string): never {
  return sema.error(span, `${what}は、この採点環境では使えません。`);
}

export const ERROR_OUT_OF_MEMORY = ErrorValue.of('OutOfMemory');
