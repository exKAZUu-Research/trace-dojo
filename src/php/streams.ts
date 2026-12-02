import { ExecutionLimitError, LIMITS } from '../interpreter/limits';
import { type FileHandle, FileSystemError, type FileSystemErrorCode, resolvePath } from '../interpreter/programIo';
import { dec, enc, stringToBytes } from './bytes';
import { notice, throwError } from './errors';
import { hasLiveObject } from './garbage';
import { rt, type Runtime } from './runtime';
import { UnsupportedFeatureError } from './unsupported';
import { PhpClass, PhpObject, type Value } from './values';

/** How many bytes PHP's streams read from a file descriptor at once. */
export const CHUNK_SIZE = 8192;

const streamClass = new PhpClass('(stream)');
const fileLocks = new WeakMap<object, Map<Stream, 'shared' | 'exclusive'>>();

export function isStream(value: Value): value is PhpObject {
  return value instanceof PhpObject && value.cls === streamClass;
}

/** The bytes a stream reads and writes. */
interface ByteStore {
  readonly length: number;
  /** The stored bytes, after pulling at least `wanted` bytes past `offset` from a source that arrives in parts. */
  bytes(offset: number, wanted: number): string;
  write(offset: number, data: string): void;
  truncate(length: number): void;
}

/** What a stream is open for, as its `fopen` mode says. */
export interface StreamMode {
  read: boolean;
  write: boolean;
  /** Whether every write goes to the end of the file. */
  append: boolean;
}

/** An open stream, which PHP's `fopen`, `opendir`, and its standard streams return as a resource. */
export class Stream {
  resource?: PhpObject;
  isClosed = false;
  /** Whether a read reached the end, which `feof` reports until a seek. */
  eof = false;
  /** Where the next read starts. */
  offset = 0;
  /** The position `ftell` reports, which a write in append mode advances from where it was, as PHP counts it. */
  position = 0;
  /** The entries an `opendir` handle reads, and how many it has read. */
  directory?: { names: string[]; index: number };
  /**
   * Whether a line read that reaches the end of the data reaches the end of the stream, as for `php://temp`, whose
   * inner memory stream PHP reads past its end when it fills the buffer that line reads use.
   */
  eofAtEnd = false;

  constructor(
    readonly mode: StreamMode,
    private readonly store?: ByteStore,
    /** The standard stream that writes go to, for a stream that only writes there. */
    readonly sink?: 'stdout' | 'output' | 'stderr',
    readonly isSeekable = true,
    private readonly lockFile?: object
  ) {}

  get lockable(): boolean {
    return this.lockFile !== undefined;
  }

  lock(operation: 'shared' | 'exclusive' | 'unlock', nonblocking: boolean): boolean {
    if (!this.lockFile) return false;
    let holders = fileLocks.get(this.lockFile);
    if (operation === 'unlock') {
      holders?.delete(this);
      return true;
    }
    if (!holders) {
      holders = new Map();
      fileLocks.set(this.lockFile, holders);
    }
    for (const [stream, held] of holders) {
      rt().spend();
      if (stream.resource && !hasLiveObject(rt(), stream.resource)) {
        stream.close();
        continue;
      }
      if (stream !== this && (operation === 'exclusive' || held === 'exclusive')) {
        if (!nonblocking) throw new UnsupportedFeatureError('競合するストリームロックの待機');
        return false;
      }
    }
    holders.set(this, operation);
    return true;
  }

  close(): void {
    this.lock('unlock', true);
    this.isClosed = true;
  }

  get length(): number {
    return this.store?.length ?? 0;
  }

  /** Reads up to `count` bytes, reaching the end when fewer remain. */
  read(count: number): string {
    const bytes = this.storeOf().bytes(this.offset, count);
    const chunk = bytes.slice(this.offset, this.offset + count);
    if (chunk.length < count) this.eof = true;
    this.advance(chunk.length);
    return chunk;
  }

  /** Reads a line with its `\n`, or `limit` bytes of it, or `undefined` at the end. */
  readLine(limit = Infinity): string | undefined {
    const line = this.readUntil('\n', limit, true);
    if (this.eofAtEnd && this.offset >= this.length) this.eof = true;
    return line;
  }

  /**
   * Reads up to the first `ending`, or `limit` bytes, keeping the ending when `keepEnding` and otherwise skipping it,
   * or returns `undefined` at the end.
   */
  // code-gauge-allow functionCognitiveComplexity -- Pulls standard input in chunks until the ending, the limit, or the end.
  readUntil(ending: string, limit: number, keepEnding: boolean): string | undefined {
    const store = this.storeOf();
    for (let wanted = CHUNK_SIZE; ; wanted *= 2) {
      rt().spend();
      const bytes = store.bytes(this.offset, wanted);
      const found = ending === '' ? -1 : bytes.indexOf(ending, this.offset);
      if (found !== -1 && (keepEnding ? found - this.offset < limit : found + ending.length - this.offset <= limit)) {
        const end = keepEnding ? Math.min(found + ending.length, this.offset + limit) : found;
        const line = bytes.slice(this.offset, end);
        this.advance(keepEnding ? line.length : line.length + ending.length);
        return line;
      }
      if (bytes.length >= this.offset + limit) return this.read(limit);
      if (bytes.length < this.offset + wanted) {
        this.eof = true;
        if (this.offset >= bytes.length) return undefined;
        return this.read(bytes.length - this.offset);
      }
    }
  }

  readRest(): string {
    const bytes = this.storeOf().bytes(this.offset, Infinity);
    rt().spend(Math.ceil((bytes.length - this.offset + 1) / 64));
    const rest = this.read(Math.max(bytes.length - this.offset, 0));
    this.eof = true;
    return rest;
  }

  write(data: string): void {
    // PHP writes to standard output past the output buffers, which only `php://output` goes through.
    if (this.sink === 'stdout' || this.sink === 'output') {
      rt().echo(data, this.sink === 'output');
      this.position += data.length;
    } else if (this.sink === 'stderr') {
      rt().echoError(data);
      this.position += data.length;
    } else {
      const store = this.storeOf();
      const at = this.mode.append ? store.length : this.offset;
      store.write(at, data);
      this.offset = at + data.length;
      this.position += data.length;
    }
  }

  truncate(length: number): void {
    this.storeOf().truncate(length);
  }

  seek(position: number): void {
    this.offset = position;
    this.position = position;
    this.eof = false;
  }

  private advance(count: number): void {
    this.offset += count;
    this.position += count;
  }

  private storeOf(): ByteStore {
    if (!this.store) throw new UnsupportedFeatureError('このストリームの読み書き');
    return this.store;
  }
}

/** The input a run's standard input streams pull from in chunks, as each reads from file descriptor 0. */
interface RawInput {
  bytes: string;
  offset: number;
}

interface StreamState {
  nextResourceId: number;
  /** The directory that relative paths start from, as an absolute path without a trailing slash except the root. */
  cwd: string;
  rawInput?: RawInput;
}

const states = new WeakMap<Runtime, StreamState>();

function stateOf(): StreamState {
  const runtime = rt();
  let state = states.get(runtime);
  if (!state) {
    // PHP's CLI predefines STDIN, STDOUT, and STDERR as resources 1 to 3 and holds resource 4 itself.
    state = { nextResourceId: 5, cwd: '/' };
    states.set(runtime, state);
  }
  return state;
}

/** Standard input, which `readline` reads byte by byte and each stream on it reads in chunks. */
export function rawInput(): RawInput {
  const state = stateOf();
  state.rawInput ??= { bytes: enc(rt().io.stdin.reader.readRest()), offset: 0 };
  return state.rawInput;
}

/** Reserves the next resource id, which every stream PHP opens takes, including those its functions open inside. */
export function takeResourceId(): number {
  return stateOf().nextResourceId++;
}

export function newStreamResource(stream: Stream, id = takeResourceId()): PhpObject {
  const object = new PhpObject(streamClass, id);
  object.internal = stream;
  stream.resource = object;
  return object;
}

/** The stream of a resource argument, which must still be open. */
export function openStream(value: Value, functionName: string, parameter = '$stream'): Stream {
  const stream = (value as PhpObject).internal as Stream;
  if (stream.isClosed) {
    throwError('TypeError', `${functionName}(): Argument #1 (${parameter}) must be an open stream resource`);
  }
  return stream;
}

/** Reports a read from a stream not open for reading, as the failed read(2) of PHP's buffer fill does. */
export function readable(stream: Stream, functionName: string): boolean {
  if (stream.mode.read) return true;
  notice(`${functionName}(): Read of ${CHUNK_SIZE} bytes failed with errno=9 Bad file descriptor`);
  return false;
}

export function writable(stream: Stream, functionName: string, length: number): boolean {
  if (stream.mode.write) return true;
  notice(`${functionName}(): Write of ${length} bytes failed with errno=9 Bad file descriptor`);
  return false;
}

export function standardInputStream(): Stream {
  return new Stream({ read: true, write: false, append: false }, new InputStore(), undefined, false);
}

export function standardOutputStream(sink: 'stdout' | 'output' | 'stderr', position = 0): Stream {
  const stream = new Stream({ read: false, write: true, append: false }, undefined, sink, false);
  stream.position = position;
  return stream;
}

export function directoryStream(names: string[]): Stream {
  const stream = new Stream({ read: false, write: false, append: false }, undefined, undefined, false);
  stream.directory = { names, index: 0 };
  return stream;
}

export function memoryStream(eofAtEnd = false, mode?: StreamMode): Stream {
  const stream = new Stream(mode ?? { read: true, write: true, append: false }, new MemoryStore());
  stream.eofAtEnd = eofAtEnd;
  return stream;
}

export function fileStream(handle: FileHandle, mode: StreamMode): Stream {
  return new Stream(mode, new FileStore(handle), undefined, true, handle.file);
}

/** A chunk of standard input at a time, as a stream's buffer reads it. */
class InputStore implements ByteStore {
  private buffer = '';

  get length(): number {
    return this.buffer.length;
  }

  bytes(offset: number, wanted: number): string {
    const raw = rawInput();
    while (this.buffer.length < offset + wanted && raw.offset < raw.bytes.length) {
      rt().spend();
      const chunk = raw.bytes.slice(raw.offset, raw.offset + CHUNK_SIZE);
      raw.offset += chunk.length;
      this.buffer += chunk;
    }
    return this.buffer;
  }

  write(): void {
    throw new UnsupportedFeatureError('標準入力への書き込み');
  }

  truncate(): void {
    throw new UnsupportedFeatureError('標準入力への書き込み');
  }
}

class MemoryStore implements ByteStore {
  private data = '';

  get length(): number {
    return this.data.length;
  }

  bytes(): string {
    return this.data;
  }

  write(offset: number, data: string): void {
    const length = Math.max(this.data.length, offset + data.length);
    rt().ensureStringFits(length);
    rt().spend(Math.ceil((length - this.data.length + data.length + 1) / 64));
    this.data = spliced(this.data, offset, data);
  }

  truncate(length: number): void {
    rt().ensureStringFits(length);
    rt().spend(Math.ceil((Math.max(length - this.data.length, 0) + 1) / 64));
    this.data = resized(this.data, length);
  }
}

/**
 * The UTF-8 bytes of each file's text as a stream last read or wrote it, which every stream of the file shares, so
 * opening the file again, as each `file_put_contents` with `FILE_APPEND` does, does not encode its text again.
 */
const encodedTexts = new WeakMap<object, { text: string; bytes: string }>();

/** A file of the run's file system, whose text PHP reads and writes as its UTF-8 bytes. */
class FileStore implements ByteStore {
  constructor(private readonly handle: FileHandle) {}

  get length(): number {
    return this.current().length;
  }

  bytes(): string {
    return this.current();
  }

  write(offset: number, data: string): void {
    const bytes = this.current();
    ensureFileFits(offset + data.length);
    const text = offset === bytes.length ? decodeStrict(data) : undefined;
    if (text === undefined) this.replace(spliced(bytes, offset, data));
    else {
      this.handle.writeAt(this.handle.content.length, text);
      this.remember(bytes + data);
    }
  }

  truncate(length: number): void {
    const bytes = this.current();
    ensureFileFits(length);
    this.replace(resized(bytes, length));
  }

  private current(): string {
    const text = this.handle.content;
    const cached = encodedTexts.get(this.handle.file);
    if (cached?.text === text) return cached.bytes;
    rt().spend(Math.ceil((text.length + 1) / 64));
    const bytes = enc(text);
    encodedTexts.set(this.handle.file, { text, bytes });
    return bytes;
  }

  private replace(bytes: string): void {
    this.handle.replace(fileText(bytes));
    this.remember(bytes);
  }

  private remember(bytes: string): void {
    encodedTexts.set(this.handle.file, { text: this.handle.content, bytes });
  }
}

/**
 * Stops the run before a file's bytes grow to `end` beyond what the run may store, before they are built. The file
 * system counts stored text in UTF-16 units, at least a third of its UTF-8 bytes, and checks the exact amount and
 * charges the write itself once the text is written.
 */
function ensureFileFits(end: number): void {
  if (end > 3 * LIMITS.maxStoredLength) throw new ExecutionLimitError('storage');
}

/** Bytes with `data` written at `offset`, past a gap of NUL bytes when the offset lies past their end. */
function spliced(bytes: string, offset: number, data: string): string {
  return bytes.slice(0, offset).padEnd(offset, '\0') + data + bytes.slice(offset + data.length);
}

function resized(bytes: string, length: number): string {
  return length <= bytes.length ? bytes.slice(0, length) : bytes.padEnd(length, '\0');
}

const strictDecoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function decodeStrict(bytes: string): string | undefined {
  // oxlint-disable-next-line no-control-regex -- ASCII bytes decode to themselves.
  if (/^[\u0000-\u007F]*$/.test(bytes)) return bytes;
  try {
    return strictDecoder.decode(stringToBytes(bytes));
  } catch {
    return undefined;
  }
}

/** The text a file holds for bytes a program writes, which must be UTF-8 since files hold text. */
export function fileText(bytes: string): string {
  const text = decodeStrict(bytes);
  if (text === undefined) throw new UnsupportedFeatureError('UTF-8 として正しくない内容のファイル');
  return text;
}

/** The text of a PHP path, as the run's file system names it, from the current directory. */
export function hostPath(path: string): string {
  if (path.includes('\0')) throw new UnsupportedFeatureError('NUL 文字を含むパス');
  const text = dec(path);
  if (/^[A-Za-z][\w+.-]*:\/\//.test(text) || text.startsWith('data:')) {
    throw new UnsupportedFeatureError(`ファイル以外の URL（${text}）`);
  }
  const { cwd } = stateOf();
  return text.startsWith('/') || cwd === '/' ? text : `${cwd}/${text}`;
}

export function currentDirectory(): string {
  return stateOf().cwd;
}

export function changeDirectory(path: string): void {
  stateOf().cwd = resolvePath(path);
}

const ERROR_MESSAGES: Record<FileSystemErrorCode, string> = {
  ENOENT: 'No such file or directory',
  EEXIST: 'File exists',
  EISDIR: 'Is a directory',
  ENOTDIR: 'Not a directory',
  ENOTEMPTY: 'Directory not empty',
  EINVAL: 'Invalid argument',
};

/** Runs a file system operation, returning the message of the error it fails with, as `strerror` writes it. */
export function fileSystemFailure(operation: () => void): string | undefined {
  try {
    operation();
    return undefined;
  } catch (error) {
    if (error instanceof FileSystemError) return ERROR_MESSAGES[error.code];
    throw error;
  }
}
