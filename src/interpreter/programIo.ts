// code-gauge-allow-file fileNcss -- Keeps POSIX virtual files, byte-offset handles, and standard-stream path resolution together.
import { type ExecutionBudget, ExecutionLimitError, LIMITS } from './limits';

export interface ProgramInput {
  stdin?: string;
  /** Additional common and JVM Kotlin source files for a multiplatform program. */
  kotlinSources?: { common: readonly string[]; jvm?: readonly string[] };
  /** The contents of the files that exist when the program starts, by path; their directories exist as well. */
  files?: Readonly<Record<string, string>>;
}

export interface ProgramOutput {
  stdout: string;
  /** Original stdout when it cannot be recovered from the UTF-8 display text. */
  stdoutBytes?: Uint8Array;
  stderr: string;
  /** The files that exist when the program ends, by path relative to the working directory, in path order. */
  finalFiles: Record<string, string>;
}

/** The working directory, which relative paths start from. */
export const WORKING_DIRECTORY = '/';
export type StandardStreamName = 'stdin' | 'stdout' | 'stderr';
export const UTF8_ENCODER = new TextEncoder();
export const UTF8_DECODER = new TextDecoder('utf-8', { ignoreBOM: true });
const STRICT_UTF8_DECODER = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/**
 * The standard streams and the file system of one run, which every language's builtins share. Files hold bytes, which
 * text reads decode as UTF-8 and text writes encode as UTF-8.
 */
export class ProgramIO {
  readonly stdin: StandardInput;
  readonly stdout: OutputChannel;
  readonly stderr: OutputChannel;
  readonly files: VirtualFileSystem;

  constructor(
    private readonly budget: ExecutionBudget,
    input: ProgramInput = {},
    outputEncoding?: 'jvm-utf8'
  ) {
    const stdin = input.stdin ?? '';
    this.stdin = new StandardInput(new TextReader(() => stdin, budget), budget);
    const written = { length: 0 };
    this.stdout = new OutputChannel(written, outputEncoding);
    this.stderr = new OutputChannel(written, outputEncoding);
    this.files = new VirtualFileSystem(budget);
    for (const [path, content] of Object.entries(input.files ?? {})) {
      this.files.createDirectory(parentOf(path), true);
      this.files.open(path, { create: 'always', truncate: true, append: false }).write(content);
    }
  }

  /**
   * Opens a file to read, which reads what the file holds as it reads, as a POSIX file descriptor does, and where
   * `/dev/stdin` or `/dev/fd/0` reads what remains of standard input.
   */
  openReader(path: string): TextReader {
    if (this.files.resolveStreamPath(path) === 'stdin') return this.stdin.reader;
    return new TextReader(this.files.openForReading(path), this.budget);
  }

  textReader(text: string): TextReader {
    return new TextReader(() => text, this.budget);
  }

  /** A reader of what a command wrote into a pipe, which `read -t 0` finds ready only while text remains. */
  pipeReader(text: string, writtenLate = false): TextReader {
    return new TextReader(() => text, this.budget, undefined, true, writtenLate);
  }

  /**
   * A reader of a text that arrives in parts, which `refill` adds when the reader has read the text so far;
   * `onEmptyPoll` runs when `read -t 0` finds nothing in hand to read.
   */
  partReader(source: () => string, refill: () => boolean, onEmptyPoll?: () => void): TextReader {
    return new TextReader(source, this.budget, refill, true, false, onEmptyPoll);
  }

  output(): ProgramOutput {
    return { stdout: this.stdout.text, stderr: this.stderr.text, finalFiles: this.files.snapshot() };
  }
}

export class StandardInput {
  isClosed = false;
  private bytes: Uint8Array | undefined;
  private bytePosition = 0;

  constructor(
    readonly reader: TextReader,
    private readonly budget: ExecutionBudget
  ) {}

  get hasUnreadBytes(): boolean {
    return this.bytes ? this.bytePosition < this.bytes.length : this.reader.text.length > 0;
  }

  readBytes(count: number): Uint8Array {
    if (!this.bytes) {
      const { text } = this.reader;
      this.budget.spend(Math.ceil((text.length + 1) / 64));
      this.bytes = UTF8_ENCODER.encode(text);
    }
    const bytes = this.bytes.subarray(this.bytePosition, this.bytePosition + count);
    this.budget.spend(Math.ceil((bytes.length + 1) / 64));
    this.bytePosition += bytes.length;
    return bytes;
  }
}

export class OutputChannel {
  text = '';
  private pendingHighSurrogate = '';
  /** Whether the program closed the stream, after which what it writes there is lost. */
  isClosed = false;
  /** The bytes of a character that a write of bytes left partly written, for a language that writes bytes. */
  private decoder: TextDecoder | undefined;

  /** @param written The length written to every channel of the run, which shares one limit. */
  constructor(
    private readonly written: { length: number },
    private readonly encoding?: 'jvm-utf8'
  ) {}

  write(text: string, transform?: (text: string) => string): void {
    if (this.isClosed) return;
    this.charge(text.length);
    const transformed = transform ? transform(text) : text;
    const encoded = this.encoding === 'jvm-utf8' ? this.encodeJvmChunk(transformed) : transformed;
    if (this.decoder && this.encoding === 'jvm-utf8') {
      const decoded = this.decoder.decode(UTF8_ENCODER.encode(encoded), { stream: true });
      this.charge(decoded.length - encoded.length);
      this.text += decoded;
    } else this.text += encoded;
  }

  /** Writes UTF-8 bytes as the text they decode to, keeping a partly written character for the next write. */
  writeBytes(bytes: Uint8Array): void {
    if (this.isClosed) return;
    this.decoder ??= new TextDecoder('utf-8', { ignoreBOM: true });
    const decoded = this.decoder.decode(bytes, { stream: true });
    this.charge(decoded.length);
    this.text += decoded;
  }

  /** Writes what a partly written character left, at close or when the program ends. */
  finishBytes(): void {
    if (!this.decoder || this.isClosed) return;
    const decoded = this.decoder.decode();
    this.decoder = undefined;
    this.charge(decoded.length);
    this.text += decoded;
  }

  private charge(length: number): void {
    this.written.length += length;
    if (this.written.length > LIMITS.maxOutputLength) throw new ExecutionLimitError('output');
  }

  private encodeJvmChunk(text: string): string {
    const chunk = this.pendingHighSurrogate + text;
    // A JVM PrintStream holds a trailing high surrogate for the next write, and process exit discards it.
    if (/[\uD800-\uDBFF]$/u.test(chunk)) {
      this.pendingHighSurrogate = chunk.slice(-1);
      return encodeJvmText(chunk.slice(0, -1));
    }
    this.pendingHighSurrogate = '';
    return encodeJvmText(chunk);
  }
}

export function encodeJvmText(text: string): string {
  return text.replaceAll(/\p{Cs}/gu, '?');
}

/** Reads a text from its start, one UTF-16 code unit or one line at a time. */
export class TextReader {
  position = 0;
  private pendingLineFeed = false;

  /**
   * @param source The text as it is now, which a file's writes may change while it is read.
   * @param refill Adds more text to the source when the reader has read all of it, telling whether it added any, for
   * a reader that reads ahead from another one in parts.
   */
  constructor(
    private readonly source: () => string,
    private readonly budget: ExecutionBudget,
    private readonly refill?: () => boolean,
    /** Whether the text comes through a pipe, which a poll finds ready only while text remains. */
    readonly throughPipe = false,
    /**
     * Whether the first poll finds the pipe empty, as its writer has not written yet then; that poll, waiting for the
     * writer, or reading ends it.
     */
    private writtenLate = false,
    private readonly onEmptyPoll?: () => void
  ) {}

  /** Whether a read found the end of the text, which shows its writer has closed the pipe. */
  private endSeen = false;

  /** Treats the writer as having written its text, as once the shell has waited for it. */
  markWritten(): void {
    this.writtenLate = false;
    this.endSeen = true;
  }

  /**
   * Whether a poll of the descriptor finds text ready to read: it answers from the text in hand and never refills,
   * so it neither starts nor waits for the command writing the pipe.
   */
  get readyToPoll(): boolean {
    // A pipe whose end a read has found is closed by its writer, which a poll finds ready, as at a file's end.
    if (!this.throughPipe || this.endSeen) return true;
    const notYetWritten = this.writtenLate && this.position === 0;
    // Time passes between polls, in which the writer writes, and a writer that has already run to its end closes the
    // pipe: a pipe with nothing left polls as not ready once, then ready.
    this.writtenLate = false;
    const ready = !notYetWritten && this.position < this.text.length;
    if (!ready) {
      this.onEmptyPoll?.();
      if (this.refill === undefined && !notYetWritten) this.endSeen = true;
    }
    return ready;
  }

  get text(): string {
    return this.source();
  }

  /** Whether no text remains, after refilling the source when it can. */
  get isAtEnd(): boolean {
    while (this.position >= this.text.length) {
      if (!this.refill?.()) {
        this.endSeen = true;
        return true;
      }
    }
    return false;
  }

  read(): string | undefined {
    this.budget.spend();
    this.skipPendingLineFeed();
    if (this.isAtEnd) return undefined;
    return this.text[this.position++];
  }

  readLine(lineEnding: 'any' | 'buffered' = 'any'): string | undefined {
    this.skipPendingLineFeed();
    if (this.isAtEnd) return undefined;
    let searched = 0;
    for (;;) {
      const { text, position } = this;
      const match = lineEnding === 'buffered' ? /[\r\n]/g : /\r\n?|\n/g;
      match.lastIndex = position + searched;
      const terminator = match.exec(text);
      // A line, or a `\r` that a `\n` may follow, that reaches the end of the text may continue in the next part.
      const isComplete =
        terminator && (lineEnding === 'buffered' || terminator[0] !== '\r' || terminator.index + 1 < text.length);
      if (isComplete || !this.refill?.()) return this.consumeLine(text, terminator, lineEnding === 'buffered');
      searched = Math.max(0, text.length - position - 1);
    }
  }

  private consumeLine(text: string, terminator: RegExpExecArray | null, buffered: boolean): string {
    const end = terminator?.index ?? text.length;
    const line = text.slice(this.position, end);
    this.position = end + (terminator?.[0].length ?? 0);
    // BufferedReader checks for LF after CR when it is read or polled again.
    this.pendingLineFeed = buffered && terminator?.[0] === '\r';
    this.budget.spend(Math.ceil((line.length + 1) / 64));
    return line;
  }

  readRest(): string {
    this.skipPendingLineFeed();
    while (this.refill?.()) {
      // Each refill adds a part until none remains.
    }
    this.endSeen = true;
    const { text } = this;
    const rest = text.slice(this.position);
    this.position = text.length;
    this.budget.spend(Math.ceil((rest.length + 1) / 64));
    return rest;
  }

  readyAfterLine(sourceReady: () => boolean): boolean {
    this.skipPendingLineFeed(sourceReady);
    return this.position < this.text.length || sourceReady();
  }

  private skipPendingLineFeed(mayRefill?: () => boolean): void {
    if (!this.pendingLineFeed) return;
    if (this.position >= this.text.length && (mayRefill?.() === false || this.isAtEnd)) return;
    this.pendingLineFeed = false;
    if (this.text[this.position] === '\n') this.position++;
  }
}

export class ReadAheadBuffer {
  readonly reader: TextReader;
  private buffered = '';

  constructor(
    io: ProgramIO,
    refill: () => boolean,
    private readonly capacity = 8192,
    private readonly stopsAtLine = false
  ) {
    this.reader = io.partReader(() => this.buffered, refill);
  }

  get hasUnreadText(): boolean {
    return this.reader.position < this.buffered.length;
  }

  readMore(source: TextReader, reserve: (length: number, added: number) => void): boolean {
    if (source.isAtEnd) return false;
    const { text, position } = source;
    let end = Math.min(position + this.capacity, text.length);
    if (this.stopsAtLine) {
      const terminator = /\r\n|[\n\r]/g;
      terminator.lastIndex = position;
      if (terminator.test(text)) end = Math.min(end, terminator.lastIndex);
    }
    source.position = end;
    return this.append(text.slice(position, end), reserve);
  }

  append(part: string, reserve?: (length: number, added: number) => void): boolean {
    if (part === '') return false;
    const kept = this.buffered.slice(this.reader.position);
    reserve?.(kept.length + part.length, part.length);
    this.buffered = kept + part;
    this.reader.position = 0;
    return true;
  }
}

/** Why a file system operation failed, named by its POSIX error code. */
export type FileSystemErrorCode = 'ENOENT' | 'EEXIST' | 'EISDIR' | 'ENOTDIR' | 'ENOTEMPTY' | 'EINVAL';

export class FileSystemError extends Error {
  constructor(
    readonly code: FileSystemErrorCode,
    /** The path as the program gave it. */
    readonly path: string
  ) {
    super(`${code}: ${path}`);
    this.name = 'FileSystemError';
  }
}

export interface OpenMode {
  /** Whether to create a missing file always, never, or only when none exists, failing if one does. */
  create: 'always' | 'never' | 'exclusive';
  truncate: boolean;
  /** Whether writes go to the end of the file, rather than over its text from its start. */
  append: boolean;
}

const EMPTY_BYTES = new Uint8Array(0);

class FileNode {
  readonly kind = 'file';
  /** Backing byte buffer; bytes `0..byteLength` are the file's contents. */
  bytes: Uint8Array = EMPTY_BYTES;
  byteLength = 0;
  /** Length of `UTF8_DECODER.decode(bytes[0..byteLength])` in UTF-16 code units, counted toward `LIMITS.maxStoredLength`. */
  storedLength = 0;
  /** Lazily decoded UTF-8 text of `bytes[0..byteLength]`, cleared when bytes change. */
  cachedText: string | undefined = '';
  /** Last verified UTF-16-to-UTF-8 offset pair in `bytes`, cleared on any write outside it. */
  textCursor: { charOffset: number; byteOffset: number } | undefined;
  rejectPendingByteWrite?: () => never;
  rejectInvalidUtf8?: () => never;
  /** Whether a path names the file, whose decoded length then counts as stored; a deleted file counts only what is written. */
  isLinked = true;
}

class DirectoryNode {
  readonly kind = 'directory';
  readonly children = new Map<string, FileNode | DirectoryNode>();
  isLinked = true;

  constructor(public location?: { parent: DirectoryNode; name: string }) {}
}

/**
 * An open file, which keeps reading and writing the same file after it is renamed or deleted, as on POSIX. A handle
 * from `open` writes; one from `openHandle` reads, writes, or both, as its program asked.
 */
export class FileHandle {
  /** Whether the program closed the handle, after which it neither reads nor writes. */
  isClosed = false;
  /** Where the next text write goes in UTF-16 code units, or `undefined` for the end of the file. */
  private textPosition: number | undefined;
  /** Where the next byte read or write goes in bytes, or `undefined` for the end of the file. */
  private bytePosition: number | undefined;
  private rejectPendingByteWrite?: () => never;
  private decoder: TextDecoder | undefined;
  private pendingUtf8Length = 0;
  private pendingUtf8Position: number | undefined;

  constructor(
    private readonly files: VirtualFileSystem,
    private readonly node: FileNode,
    append: boolean,
    readonly canWrite = true,
    readonly canRead = false
  ) {
    this.textPosition = append ? undefined : 0;
    this.bytePosition = append ? undefined : 0;
  }

  /** An object that stands for the file the handle opens, the same for every handle of that file. */
  get file(): object {
    return this.node;
  }

  get byteLength(): number {
    this.requireCompleteByteWrite();
    return this.node.byteLength;
  }

  get hasUnreadBytes(): boolean {
    return this.bytePosition !== undefined && this.bytePosition < this.byteLength;
  }

  read(): string {
    return this.files.readNode(this.node);
  }

  write(text: string): void {
    this.writeAt(this.textPosition ?? this.node.storedLength, text);
    if (this.textPosition !== undefined) this.textPosition += text.length;
  }

  /** The file's text as it is now, for a language that keeps its own position in the file. */
  get content(): string {
    return this.files.textOf(this.node);
  }

  seekBytesToEnd(): void {
    this.requireCompleteByteWrite();
    this.bytePosition = this.node.byteLength;
  }

  /** Marks or clears a pending-write guard on the file (e.g., an unflushed stream whose file must not be reopened). */
  setPendingWrite(rejectPending?: () => never): void {
    if (this.node.rejectPendingByteWrite !== this.rejectPendingByteWrite) this.requireCompleteByteWrite();
    this.rejectPendingByteWrite = rejectPending;
    this.files.setPendingByteWrite(this.node, rejectPending);
  }

  /** Writes raw bytes at the handle's byte offset or the end of the file. */
  writeBytes(bytes: Uint8Array): void {
    if (this.node.rejectPendingByteWrite !== this.rejectPendingByteWrite) this.requireCompleteByteWrite();
    if (bytes.length > 0) {
      const start = this.bytePosition ?? this.node.byteLength;
      this.files.writeBytesAt(this.node, start, bytes, this.rejectPendingByteWrite);
      if (this.bytePosition !== undefined) this.bytePosition += bytes.length;
    }
  }

  writeRawBytes(bytes: Uint8Array, rejectInvalid: () => never): void {
    if (bytes.length === 0) return;
    const start = this.bytePosition ?? this.node.byteLength;
    this.files.writeRawBytesAt(this.node, start, bytes, rejectInvalid);
    if (this.bytePosition !== undefined) this.bytePosition += bytes.length;
  }

  requireCompleteByteWrite(): void {
    this.node.rejectPendingByteWrite?.();
  }

  readBytes(count: number, position?: number, delimiter?: number): Uint8Array {
    const start = position ?? this.bytePosition ?? this.byteLength;
    const bytes = this.files.readBytesAt(this.node, start, count, delimiter);
    if (position === undefined) this.bytePosition = start + bytes.length;
    return bytes;
  }

  /** Writes at a UTF-16 position that the caller keeps instead of the handle's byte offset. */
  writeAt(position: number, text: string): void {
    this.files.writeAt(this.node, position, text);
  }

  replace(text: string): void {
    this.files.replace(this.node, text);
  }

  writeUtf8Chunk(bytes: Uint8Array, rejectIncomplete: () => never, position?: number): number {
    if (this.pendingUtf8Length && position !== this.pendingUtf8Position) rejectIncomplete();
    if (this.node.rejectPendingByteWrite !== this.rejectPendingByteWrite) this.requireCompleteByteWrite();
    this.decoder ??= new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
    const complete = UTF8_ENCODER.encode(this.decoder.decode(bytes, { stream: true }));
    const pending = this.pendingUtf8Length + bytes.length - complete.length;
    if (complete.length > 0) {
      const start = position ?? this.bytePosition ?? this.node.byteLength;
      this.files.writeBytesAt(this.node, start, complete, this.rejectPendingByteWrite, true);
      if (position === undefined && this.bytePosition !== undefined) this.bytePosition += complete.length;
    }
    const nextPending = pending ? rejectIncomplete : undefined;
    this.rejectPendingByteWrite = nextPending;
    this.files.setPendingByteWrite(this.node, nextPending);
    this.pendingUtf8Length = pending;
    this.pendingUtf8Position = position === undefined ? undefined : position + complete.length;
    return complete.length;
  }

  close(): void {
    this.isClosed = true;
    this.rejectPendingByteWrite?.();
  }
}

export class DirectoryHandle {
  isClosed = false;

  constructor(
    private readonly node: DirectoryNode,
    private readonly budget: ExecutionBudget
  ) {}

  path(): string {
    const names: string[] = [];
    let current = this.node;
    while (current.location) {
      this.budget.spend();
      const { parent, name } = current.location;
      if (!current.isLinked) throw new FileSystemError('ENOENT', name);
      names.push(name);
      current = parent;
    }
    return `/${names.toReversed().join('/')}`;
  }

  entries(): { name: string; kind: 'file' | 'directory' }[] {
    const children = this.node.children;
    this.budget.spend(children.size);
    return [...children]
      .toSorted(([left], [right]) => (left < right ? -1 : 1))
      .map(([name, child]) => ({ name, kind: child.kind }));
  }
}

type FileSystemNode = FileNode | DirectoryNode;

/**
 * Where a path leads: the directory holding its entry, the entry's name (empty for the root), the entry, and the
 * names of the absolute path to it.
 */
interface Location {
  parent: DirectoryNode;
  name: string;
  node: FileSystemNode | undefined;
  names: string[];
  /** Whether the path must name a directory, as one ending with `/`, `.`, or `..` does. */
  namesDirectory: boolean;
  /** The path's last name when it is `.` or `..`, which names a directory but no entry to remove or rename. */
  dots: '.' | '..' | undefined;
}

interface Step {
  directory: DirectoryNode;
  name: string;
}

const DEV_STREAMS: Readonly<Record<string, StandardStreamName>> = {
  stdin: 'stdin',
  stdout: 'stdout',
  stderr: 'stderr',
};
const DEV_FDS: Readonly<Record<string, StandardStreamName>> = {
  '0': 'stdin',
  '1': 'stdout',
  '2': 'stderr',
};

type StreamStep =
  | { kind: 'real'; dir: DirectoryNode }
  | { kind: 'dev'; dir: DirectoryNode | undefined }
  | { kind: 'devFd'; dir: DirectoryNode | undefined };

/**
 * An in-memory file system holding byte files, whose total decoded UTF-16 length is bounded by {@link LIMITS}. Each
 * call charges the run for the names of its paths, which a program can make as long as its strings.
 */
export class VirtualFileSystem {
  private readonly root = new DirectoryNode();
  private readonly pendingByteWrites = new Set<FileNode>();
  private readonly dirtyUtf8Files = new Set<FileNode>();
  /** The total decoded UTF-16 length of linked files and of all writes to files deleted while open. */
  private storedLength = 0;

  constructor(private readonly budget: ExecutionBudget) {}

  /**
   * Resolves `path` component-by-component to a standard stream (`/dev/stdin`, `/dev/stdout`, `/dev/stderr`, or
   * `/dev/fd/0..2`), failing with `ENOENT` or `ENOTDIR` when an intermediate component is missing or is a file.
   */
  resolveStreamPath(path: string): StandardStreamName | undefined {
    const { components, namesDirectory } = this.componentsOf(path);
    const last = components.pop();
    const steps: StreamStep[] = [{ kind: 'real', dir: this.root }];
    for (const name of components) {
      if (!this.enterStreamStep(steps, name, path)) return undefined;
    }
    if (last === undefined || last === '.' || last === '..') return undefined;
    const top = steps.at(-1) as StreamStep;
    if (top.kind === 'dev' && Object.hasOwn(DEV_STREAMS, last)) {
      if (namesDirectory) throw new FileSystemError('ENOTDIR', path);
      return DEV_STREAMS[last];
    }
    if (top.kind === 'devFd' && Object.hasOwn(DEV_FDS, last)) {
      if (namesDirectory) throw new FileSystemError('ENOTDIR', path);
      return DEV_FDS[last];
    }
    return undefined;
  }

  private enterStreamStep(steps: StreamStep[], name: string, path: string): boolean {
    if (name === '.') return true;
    if (name === '..') {
      if (steps.length > 1) steps.pop();
      return true;
    }
    const top = steps.at(-1) as StreamStep;
    const special = this.specialStreamStep(steps.length, top, name, path);
    if (special) {
      steps.push(special);
      return true;
    }
    const child = top.dir?.children.get(name);
    if (!child) throw new FileSystemError('ENOENT', path);
    if (child.kind === 'file') throw new FileSystemError('ENOTDIR', path);
    steps.push({ kind: 'real', dir: child });
    return true;
  }

  private specialStreamStep(depth: number, top: StreamStep, name: string, path: string): StreamStep | undefined {
    if (depth === 1 && top.kind === 'real' && name === 'dev') {
      const realDev = this.root.children.get('dev');
      if (realDev?.kind === 'file') throw new FileSystemError('ENOTDIR', path);
      return { kind: 'dev', dir: realDev };
    }
    if (top.kind === 'dev' && name === 'fd') {
      const realFd = top.dir?.children.get('fd');
      if (realFd?.kind === 'file') throw new FileSystemError('ENOTDIR', path);
      return { kind: 'devFd', dir: realFd };
    }
    if (
      (top.kind === 'dev' && Object.hasOwn(DEV_STREAMS, name)) ||
      (top.kind === 'devFd' && Object.hasOwn(DEV_FDS, name))
    ) {
      throw new FileSystemError('ENOTDIR', path);
    }
    return undefined;
  }

  kindOf(path: string, errors: 'ignore' | 'propagate' = 'ignore'): 'file' | 'directory' | undefined {
    return this.existingNode(path, errors)?.kind;
  }

  stat(
    path: string,
    errors: 'ignore' | 'propagate' = 'ignore'
  ): { kind: 'file' | 'directory'; byteLength: number } | undefined {
    const node = this.existingNode(path, errors);
    if (!node) return undefined;
    if (node.kind === 'directory') return { kind: 'directory', byteLength: 0 };
    node.rejectPendingByteWrite?.();
    return { kind: 'file', byteLength: node.byteLength };
  }

  private existingNode(path: string, errors: 'ignore' | 'propagate' = 'ignore'): FileSystemNode | undefined {
    try {
      return this.locate(path).node;
    } catch (error) {
      if (error instanceof FileSystemError && (errors === 'ignore' || error.code === 'ENOENT')) return undefined;
      throw error;
    }
  }

  readFile(path: string): string {
    return this.readNode(this.fileNodeOf(path));
  }

  readBytes(path: string): Uint8Array {
    const node = this.fileNodeOf(path);
    return this.readBytesAt(node, 0, node.byteLength);
  }

  byteLengthOf(path: string): number {
    const node = this.fileNodeOf(path);
    node.rejectPendingByteWrite?.();
    return node.byteLength;
  }

  readNode(node: FileNode): string {
    const content = this.textOf(node);
    this.budget.spend(Math.ceil((content.length + 1) / 64));
    return content;
  }

  textOf(node: FileNode): string {
    node.rejectPendingByteWrite?.();
    return this.decodeNodeText(node);
  }

  /** The text of a file as it is whenever it is called, which follows the file after a rename or a deletion. */
  openForReading(path: string): () => string {
    const node = this.fileNodeOf(path);
    node.rejectPendingByteWrite?.();
    return () => this.textOf(node);
  }

  openForReadingBytes(path: string): (position: number, count: number, delimiter?: number) => Uint8Array {
    const node = this.fileNodeOf(path);
    node.rejectPendingByteWrite?.();
    return (position, count, delimiter) => this.readBytesAt(node, position, count, delimiter);
  }

  readBytesAt(node: FileNode, position: number, count: number, delimiter?: number): Uint8Array {
    node.rejectPendingByteWrite?.();
    const start = Math.min(position, node.byteLength);
    let end = Math.min(start + count, node.byteLength);
    if (delimiter !== undefined) {
      const index = node.bytes.subarray(start, end).indexOf(delimiter);
      if (index !== -1) end = start + index + 1;
    }
    this.budget.spend(Math.ceil((end - start + 1) / 64));
    return node.bytes.slice(start, end);
  }

  /** @param beforeOpen Runs once the file exists and is truncated; when it throws, the file is restored as it was. */
  open(path: string, mode: OpenMode, read = false, beforeOpen?: () => void): FileHandle {
    const { parent, name, node: existing, namesDirectory } = this.locate(path);
    if (existing && mode.create === 'exclusive') throw new FileSystemError('EEXIST', path);
    if (existing?.kind === 'directory' || name === '' || namesDirectory) throw new FileSystemError('EISDIR', path);
    if (!existing && mode.create === 'never') throw new FileSystemError('ENOENT', path);
    const node = existing ?? new FileNode();
    node.rejectPendingByteWrite?.();
    const saved = {
      bytes: node.bytes,
      byteLength: node.byteLength,
      storedLength: node.storedLength,
      cachedText: node.cachedText,
      rejectInvalidUtf8: node.rejectInvalidUtf8,
    };
    parent.children.set(name, node);
    if (mode.truncate) {
      this.storedLength -= node.storedLength;
      this.dirtyUtf8Files.delete(node);
      node.bytes = EMPTY_BYTES;
      node.byteLength = 0;
      node.storedLength = 0;
      node.cachedText = '';
      node.textCursor = undefined;
      node.rejectInvalidUtf8 = undefined;
    }
    try {
      beforeOpen?.();
    } catch (error) {
      if (existing) this.restoreFileAfterOpen(node, saved, mode.truncate);
      else parent.children.delete(name);
      throw error;
    }
    return new FileHandle(this, node, mode.append, true, read);
  }

  private restoreFileAfterOpen(
    node: FileNode,
    saved: Pick<FileNode, 'bytes' | 'byteLength' | 'storedLength' | 'cachedText' | 'rejectInvalidUtf8'>,
    truncated: boolean
  ): void {
    Object.assign(node, saved);
    node.textCursor = undefined;
    if (!truncated) return;
    this.storedLength += node.storedLength;
    if (node.rejectInvalidUtf8) this.dirtyUtf8Files.add(node);
  }

  /**
   * Opens a file to read, to write with `write`'s mode, or both, as POSIX `open` does: a directory opens only to read,
   * and a file opened to read reads its text as it is when read.
   */
  openHandle(
    path: string,
    access: { read: boolean; write?: OpenMode; allowDirectory?: boolean }
  ): FileHandle | DirectoryHandle {
    if (access.write) return this.open(path, access.write, access.read);
    const { node } = this.locate(path);
    if (!node) throw new FileSystemError('ENOENT', path);
    if (node.kind === 'directory') {
      if (access.allowDirectory === false) throw new FileSystemError('EISDIR', path);
      return new DirectoryHandle(node, this.budget);
    }
    node.rejectPendingByteWrite?.();
    return new FileHandle(this, node, false, false, true);
  }

  openDirectory(path: string): DirectoryHandle {
    const { node } = this.locate(path);
    if (!node) throw new FileSystemError('ENOENT', path);
    if (node.kind !== 'directory') throw new FileSystemError('ENOTDIR', path);
    return new DirectoryHandle(node, this.budget);
  }

  /** The file a path names, the same object as {@link FileHandle.file} of its handles, or `undefined` for none. */
  fileOf(path: string): object | undefined {
    try {
      const { node } = this.locate(path);
      return node?.kind === 'file' ? node : undefined;
    } catch (error) {
      if (error instanceof FileSystemError) return undefined;
      throw error;
    }
  }

  writeAt(node: FileNode, position: number, text: string): void {
    node.rejectPendingByteWrite?.();
    if (node.rejectInvalidUtf8) this.decodeNodeText(node);
    if (text === '') return;
    if (position === node.storedLength) {
      this.appendText(node, text);
      return;
    }
    if (position + text.length <= node.storedLength && this.overwriteTextBytes(node, position, text)) return;
    const current = this.decodeNodeText(node);
    this.budget.spend(Math.ceil((text.length + Math.max(position - current.length, 0) + 1) / 64));
    // Writing past the end, as a handle may after another truncates the file, leaves a gap of NUL characters.
    const padded = current.padEnd(position, '\0');
    const updated = `${padded.slice(0, position)}${text}${padded.slice(position + text.length)}`;
    const wellFormed = updated.isWellFormed() ? updated : updated.toWellFormed();
    const gap = Math.max(position - current.length, 0);
    this.commitStoredLength(node, wellFormed.length, text.length + gap);
    const encoded = UTF8_ENCODER.encode(wellFormed);
    node.bytes = encoded;
    node.byteLength = encoded.length;
    node.storedLength = wellFormed.length;
    node.cachedText = wellFormed;
    node.textCursor = undefined;
  }

  private appendText(node: FileNode, text: string): void {
    const wellFormed = text.isWellFormed() ? text : text.toWellFormed();
    const encoded = UTF8_ENCODER.encode(wellFormed);
    const nextNodeStoredLength = node.storedLength + wellFormed.length;
    this.commitStoredLength(node, nextNodeStoredLength, wellFormed.length);
    this.budget.spend(Math.ceil((encoded.length + 1) / 64));
    const newLength = node.byteLength + encoded.length;
    node.bytes = writeFileBytes(node.bytes, node.byteLength, newLength, node.byteLength, encoded);
    node.byteLength = newLength;
    node.storedLength = nextNodeStoredLength;
    node.cachedText = node.cachedText === undefined ? undefined : `${node.cachedText}${wellFormed}`;
    node.textCursor = { charOffset: nextNodeStoredLength, byteOffset: newLength };
  }

  private overwriteTextBytes(node: FileNode, position: number, text: string): boolean {
    if (!text.isWellFormed()) return false;
    const cursor = node.textCursor;
    const base = cursor && cursor.charOffset <= position ? cursor : { charOffset: 0, byteOffset: 0 };
    const startByte = advanceUtf16Bytes(node.bytes, node.byteLength, base.byteOffset, position - base.charOffset);
    if (startByte === undefined) return false;
    const endByte = advanceUtf16Bytes(node.bytes, node.byteLength, startByte, text.length);
    if (endByte === undefined) return false;
    const encoded = UTF8_ENCODER.encode(text);
    const oldSpan = endByte - startByte;
    const newLength = node.byteLength - oldSpan + encoded.length;
    if (node.isLinked && newLength > 3 * LIMITS.maxStoredLength) throw new ExecutionLimitError('storage');
    this.budget.spend(Math.ceil((startByte - base.byteOffset + encoded.length + 1) / 64));
    this.commitStoredLength(node, node.storedLength, text.length);
    if (encoded.length === oldSpan) {
      node.bytes.set(encoded, startByte);
    } else {
      const updated = new Uint8Array(Math.max(64, newLength));
      updated.set(node.bytes.subarray(0, startByte), 0);
      updated.set(encoded, startByte);
      updated.set(node.bytes.subarray(endByte, node.byteLength), startByte + encoded.length);
      node.bytes = updated;
      node.byteLength = newLength;
    }
    node.cachedText = undefined;
    node.textCursor = { charOffset: position + text.length, byteOffset: startByte + encoded.length };
    return true;
  }

  replace(node: FileNode, text: string): void {
    node.rejectPendingByteWrite?.();
    this.budget.spend(Math.ceil((text.length + 1) / 64));
    const wellFormed = text.isWellFormed() ? text : text.toWellFormed();
    this.commitStoredLength(node, wellFormed.length, wellFormed.length);
    const encoded = UTF8_ENCODER.encode(wellFormed);
    this.dirtyUtf8Files.delete(node);
    node.rejectInvalidUtf8 = undefined;
    node.bytes = encoded;
    node.byteLength = encoded.length;
    node.storedLength = wellFormed.length;
    node.cachedText = wellFormed;
    node.textCursor = undefined;
  }

  setPendingByteWrite(node: FileNode, rejectPending: (() => never) | undefined): void {
    node.rejectPendingByteWrite = rejectPending;
    if (rejectPending) this.pendingByteWrites.add(node);
    else this.pendingByteWrites.delete(node);
  }

  requireCompleteByteWrites(): void {
    this.pendingByteWrites.values().next().value?.rejectPendingByteWrite?.();
    for (const node of this.dirtyUtf8Files) this.decodeNodeText(node);
  }

  writeBytesAt(
    node: FileNode,
    position: number,
    bytes: Uint8Array,
    allowedPending?: () => never,
    strictOverwrite = false
  ): void {
    if (node.rejectPendingByteWrite && node.rejectPendingByteWrite !== allowedPending) node.rejectPendingByteWrite();
    if (bytes.length === 0) return;
    const initial = node.bytes;
    const oldLength = node.byteLength;
    const newLength = Math.max(oldLength, position + bytes.length);
    const written = bytes.length + Math.max(position - oldLength, 0);
    // Each UTF-16 code unit accounts for at most three UTF-8 bytes, even in replacement mode.
    if (node.isLinked && newLength > 3 * LIMITS.maxStoredLength) throw new ExecutionLimitError('storage');
    const overwrites = position < oldLength;
    this.budget.spend(Math.ceil(((strictOverwrite && overwrites ? newLength : written) + 1) / 64));
    const window = measureUtf8Window(initial, oldLength, newLength, position, bytes.length);
    const overwritten =
      overwrites && newLength <= initial.length
        ? initial.slice(position, Math.min(oldLength, position + bytes.length))
        : undefined;
    const buffer = writeFileBytes(initial, oldLength, newLength, position, bytes);
    try {
      const decoded =
        strictOverwrite && overwrites ? STRICT_UTF8_DECODER.decode(buffer.subarray(0, newLength)) : undefined;
      const nextNodeStoredLength =
        node.storedLength -
        window.oldTextLength +
        UTF8_DECODER.decode(buffer.subarray(window.start, window.end)).length;
      this.commitStoredLength(node, nextNodeStoredLength, written);
      node.bytes = buffer;
      node.byteLength = newLength;
      node.storedLength = nextNodeStoredLength;
      node.cachedText = decoded;
      node.textCursor = undefined;
    } catch (error) {
      if (overwritten) initial.set(overwritten, position);
      throw error;
    }
  }

  private commitStoredLength(node: FileNode, nextNodeStoredLength: number, unlinkedWritten: number): void {
    const nextStoredLength =
      this.storedLength + (node.isLinked ? nextNodeStoredLength - node.storedLength : unlinkedWritten);
    if (nextStoredLength > LIMITS.maxStoredLength) throw new ExecutionLimitError('storage');
    this.storedLength = nextStoredLength;
  }

  writeRawBytesAt(node: FileNode, position: number, bytes: Uint8Array, rejectInvalid: () => never): void {
    this.writeBytesAt(node, position, bytes);
    if (node.isLinked) this.dirtyUtf8Files.add(node);
    node.rejectInvalidUtf8 = rejectInvalid;
  }

  private decodeNodeText(node: FileNode): string {
    if (node.rejectInvalidUtf8) {
      this.budget.spend(Math.ceil((node.byteLength + 1) / 64));
      let content: string;
      try {
        content = STRICT_UTF8_DECODER.decode(node.bytes.subarray(0, node.byteLength));
      } catch (error) {
        if (error instanceof TypeError) node.rejectInvalidUtf8();
        throw error;
      }
      this.dirtyUtf8Files.delete(node);
      node.rejectInvalidUtf8 = undefined;
      node.cachedText = content;
      return content;
    }
    if (node.cachedText === undefined) {
      this.budget.spend(Math.ceil((node.byteLength + 1) / 64));
      node.cachedText = UTF8_DECODER.decode(node.bytes.subarray(0, node.byteLength));
    }
    return node.cachedText;
  }

  /**
   * Creates a directory, with its missing ancestors when `recursive`, returning the absolute path of the first
   * directory it created, or `undefined` when all of them existed.
   */
  createDirectory(path: string, recursive: boolean): string | undefined {
    if (!recursive) {
      const { parent, name, node, names } = this.locate(path);
      if (name === '' || node) throw new FileSystemError('EEXIST', path);
      parent.children.set(name, new DirectoryNode({ parent, name }));
      return `/${names.join('/')}`;
    }
    const { components } = this.componentsOf(path);
    const steps: Step[] = [{ directory: this.root, name: '' }];
    let firstCreated: string | undefined;
    for (const [index, name] of components.entries()) {
      const current = (steps.at(-1) as Step).directory;
      if (name !== '.' && name !== '..' && !current.children.has(name)) {
        current.children.set(name, new DirectoryNode({ parent: current, name }));
        firstCreated ??= `/${[...steps.slice(1).map((step) => step.name), name].join('/')}`;
      }
      if (current.children.get(name)?.kind === 'file' && index === components.length - 1) {
        throw new FileSystemError('EEXIST', path);
      }
      this.enter(steps, name, path);
    }
    return firstCreated;
  }

  /** Whether two paths name one file or directory, where a path that names nothing names no file. */
  isSameFile(path: string, other: string): boolean {
    try {
      const { node } = this.locate(path);
      return node !== undefined && node === this.locate(other).node;
    } catch (error) {
      if (error instanceof FileSystemError) return false;
      throw error;
    }
  }

  /** Removes a file or an empty directory, or only one of `kind` when it is given. */
  remove(path: string, kind?: 'file' | 'directory'): void {
    const { parent, name, node, dots } = this.locate(path);
    if (name === '' || (dots && kind !== 'file')) {
      throw new FileSystemError(kind === 'file' ? 'EISDIR' : dots === '..' ? 'ENOTEMPTY' : 'EINVAL', path);
    }
    if (!node) throw new FileSystemError('ENOENT', path);
    if (kind === 'file' && node.kind === 'directory') throw new FileSystemError('EISDIR', path);
    if (kind === 'directory' && node.kind === 'file') throw new FileSystemError('ENOTDIR', path);
    if (node.kind === 'directory' && node.children.size > 0) throw new FileSystemError('ENOTEMPTY', path);
    parent.children.delete(name);
    this.release(node);
  }

  /** The names in a directory, in code unit order. */
  list(path: string): string[] {
    const { node } = this.locate(path);
    if (!node) throw new FileSystemError('ENOENT', path);
    if (node.kind === 'file') throw new FileSystemError('ENOTDIR', path);
    this.budget.spend(Math.ceil((node.children.size + 1) / 16));
    return [...node.children.keys()].toSorted();
  }

  /** Moves a file or a directory, replacing a file at the target, or an empty directory with a directory. */
  rename(from: string, to: string): void {
    const source = this.locate(from);
    if (!source.node || source.name === '' || source.dots) {
      throw new FileSystemError(source.node ? 'EINVAL' : 'ENOENT', from);
    }
    const target = this.locate(to);
    if (isInside(target.names, source.names) || target.name === '' || target.dots) {
      throw new FileSystemError('EINVAL', to);
    }
    const { node } = source;
    const existing = target.node;
    if (node.kind === 'file' && target.namesDirectory) throw new FileSystemError('ENOTDIR', to);
    if (existing === node) return;
    const conflict = existing ? replacementConflictOf(node, existing) : undefined;
    if (conflict) throw new FileSystemError(conflict, to);
    source.parent.children.delete(source.name);
    target.parent.children.set(target.name, node);
    if (node.kind === 'directory') node.location = { parent: target.parent, name: target.name };
    if (existing) this.release(existing);
  }

  /** The files by path relative to the working directory, in path order, decoded as UTF-8. */
  snapshot(): Record<string, string> {
    const files: [string, string][] = [];
    // An explicit stack, since a program may nest directories deeper than the host's call stack.
    const pending: [DirectoryNode, string][] = [[this.root, '']];
    for (let entry = pending.pop(); entry; entry = pending.pop()) {
      const [directory, prefix] = entry;
      for (const [name, node] of directory.children) {
        if (node.kind === 'file') {
          files.push([`${prefix}${name}`, this.decodeNodeText(node)]);
        } else pending.push([node, `${prefix}${name}/`]);
      }
    }
    return Object.fromEntries(files.toSorted(([a], [b]) => (a < b ? -1 : 1)));
  }

  private release(node: FileSystemNode): void {
    node.isLinked = false;
    if (node.kind === 'file') {
      this.dirtyUtf8Files.delete(node);
      this.storedLength -= node.storedLength;
    }
  }

  private fileNodeOf(path: string): FileNode {
    const { node } = this.locate(path);
    if (!node) throw new FileSystemError('ENOENT', path);
    if (node.kind === 'directory') throw new FileSystemError('EISDIR', path);
    return node;
  }

  /**
   * Walks a path once, name by name as Linux resolves one, so that `..` leaves a directory only after entering it,
   * failing when a directory on the way is missing or is a file.
   */
  private locate(path: string): Location {
    const { components, namesDirectory, dots } = this.componentsOf(path);
    const last = components.pop();
    const steps: Step[] = [{ directory: this.root, name: '' }];
    for (const name of components) this.enter(steps, name, path);
    if (last === '..' && steps.length > 1) steps.pop();
    const names = steps.slice(1).map((step) => step.name);
    if (last === undefined || last === '.' || last === '..') {
      // The path names a directory it walked through, as `a/.` names `a` and `a/..` the directory holding `a`.
      const { directory, name } = steps.at(-1) as Step;
      return { parent: steps.at(-2)?.directory ?? this.root, name, node: directory, names, namesDirectory, dots };
    }
    const parent = (steps.at(-1) as Step).directory;
    const node = parent.children.get(last);
    if (namesDirectory && node?.kind === 'file') throw new FileSystemError('ENOTDIR', path);
    return { parent, name: last, node, names: [...names, last], namesDirectory, dots };
  }

  /**
   * Enters the directory a name names, stays with `.`, or with `..` leaves the current one, which the root never
   * does.
   */
  private enter(steps: Step[], name: string, path: string): void {
    if (name === '.') return;
    if (name === '..') {
      if (steps.length > 1) steps.pop();
      return;
    }
    const child = (steps.at(-1) as Step).directory.children.get(name);
    if (!child) throw new FileSystemError('ENOENT', path);
    if (child.kind === 'file') throw new FileSystemError('ENOTDIR', path);
    steps.push({ directory: child, name });
  }

  /**
   * The names of a path from the root, keeping `.` and `..` for the walk to resolve, and whether the path must name a
   * directory, while charging the run for reading the path and walking its names.
   */
  private componentsOf(path: string): {
    components: string[];
    namesDirectory: boolean;
    dots: '.' | '..' | undefined;
  } {
    this.budget.spend(Math.ceil((path.length + 1) / 16));
    const absolute = path.startsWith('/') ? path : `${WORKING_DIRECTORY}/${path}`;
    const raw = absolute.split('/');
    const components = raw.filter((name) => name !== '');
    this.budget.spend(components.length);
    // The last name decides the dots, which trailing slashes do not change.
    const last = components.at(-1);
    const dots = last === '.' || last === '..' ? last : undefined;
    return { components, namesDirectory: raw.at(-1) === '' || dots !== undefined, dots };
  }
}

/** Whether a path lies inside a directory, which a directory cannot move into, both given by their names. */
function isInside(pathSegments: readonly string[], directorySegments: readonly string[]): boolean {
  return (
    pathSegments.length > directorySegments.length &&
    directorySegments.every((segment, index) => pathSegments[index] === segment)
  );
}

/** Why an entry cannot replace another, as POSIX `rename` allows only a file over a file or a directory over an empty one. */
function replacementConflictOf(node: FileSystemNode, existing: FileSystemNode): FileSystemErrorCode | undefined {
  if (existing.kind === 'file') return node.kind === 'file' ? undefined : 'ENOTDIR';
  if (node.kind === 'file') return 'EISDIR';
  return existing.children.size > 0 ? 'ENOTEMPTY' : undefined;
}

/** The absolute path that a path names by its text, which needs no file system, as for `/dev/stdin` and input files. */
export function resolvePath(path: string): string {
  return `/${segmentsOf(path).join('/')}`;
}

/** The parent of a path, which is the path itself when it is the root. */
export function parentOf(path: string): string {
  return resolvePath(`${resolvePath(path)}/..`);
}

function segmentsOf(path: string): string[] {
  const absolute = path.startsWith('/') ? path : `${WORKING_DIRECTORY}/${path}`;
  const segments: string[] = [];
  for (const segment of absolute.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') segments.pop();
    else segments.push(segment);
  }
  return segments;
}

/**
 * Advances `units` UTF-16 code units from `byteOffset` in valid UTF-8 `bytes[0..length]`, returning the ending byte
 * offset, or `undefined` if an invalid byte is hit or `units` stops inside a 4-byte surrogate pair.
 */
function advanceUtf16Bytes(bytes: Uint8Array, length: number, byteOffset: number, units: number): number | undefined {
  let index = byteOffset;
  let remaining = units;
  while (remaining > 0) {
    if (index >= length) return undefined;
    const width = validUtf8CharWidth(bytes, length, index);
    if (width === 0) return undefined;
    const utf16Units = width === 4 ? 2 : 1;
    if (remaining < utf16Units) return undefined;
    index += width;
    remaining -= utf16Units;
  }
  return index;
}

function validUtf8CharWidth(bytes: Uint8Array, length: number, index: number): number {
  const lead = bytes[index];
  if (lead < 0x80) return 1;
  if (lead >= 0xc2 && lead <= 0xdf) return index + 1 < length && isContinuation(bytes[index + 1]) ? 2 : 0;
  if (lead >= 0xe0 && lead <= 0xef) return isValid3ByteUtf8(bytes, length, index, lead) ? 3 : 0;
  if (lead >= 0xf0 && lead <= 0xf4) return isValid4ByteUtf8(bytes, length, index, lead) ? 4 : 0;
  return 0;
}

function isValid3ByteUtf8(bytes: Uint8Array, length: number, index: number, lead: number): boolean {
  if (index + 2 >= length) return false;
  const second = bytes[index + 1];
  const min = lead === 0xe0 ? 0xa0 : 0x80;
  const max = lead === 0xed ? 0x9f : 0xbf;
  return second >= min && second <= max && isContinuation(bytes[index + 2]);
}

function isValid4ByteUtf8(bytes: Uint8Array, length: number, index: number, lead: number): boolean {
  if (index + 3 >= length) return false;
  const second = bytes[index + 1];
  const min = lead === 0xf0 ? 0x90 : 0x80;
  const max = lead === 0xf4 ? 0x8f : 0xbf;
  return second >= min && second <= max && isContinuation(bytes[index + 2]) && isContinuation(bytes[index + 3]);
}

function isContinuation(byte: number): boolean {
  return (byte & 0xc0) === 0x80;
}

function measureUtf8Window(
  bytes: Uint8Array,
  oldLength: number,
  newLength: number,
  position: number,
  writtenLength: number
): { start: number; end: number; oldTextLength: number } {
  const start = utf8WindowStart(bytes, Math.min(position, oldLength));
  const end = utf8WindowEnd(bytes, oldLength, Math.min(newLength, position + writtenLength));
  return { start, end, oldTextLength: UTF8_DECODER.decode(bytes.subarray(start, Math.min(oldLength, end))).length };
}

function utf8WindowStart(bytes: Uint8Array, start: number): number {
  let index = start;
  while (index > 0 && start - index < 3 && (bytes[index - 1] & 0xc0) === 0x80) index--;
  if (index > 0 && bytes[index - 1] >= 0xc0) index--;
  return index;
}

function utf8WindowEnd(bytes: Uint8Array, length: number, end: number): number {
  let index = end;
  while (index < length && index - end < 3 && (bytes[index] & 0xc0) === 0x80) index++;
  return index;
}

function writeFileBytes(
  initial: Uint8Array,
  oldLength: number,
  newLength: number,
  position: number,
  bytes: Uint8Array
): Uint8Array {
  const buffer = growByteBuffer(initial, oldLength, newLength);
  if (position > oldLength) buffer.fill(0, oldLength, position);
  buffer.set(bytes, position);
  return buffer;
}

function growByteBuffer(buffer: Uint8Array, oldLength: number, newLength: number): Uint8Array {
  if (newLength <= buffer.length) return buffer;
  let capacity = Math.max(64, buffer.length * 2);
  while (capacity < newLength) capacity *= 2;
  const grown = new Uint8Array(capacity);
  grown.set(buffer.subarray(0, oldLength));
  return grown;
}
