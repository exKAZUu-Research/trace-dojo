import type { FileHandle, ProgramIO } from '../../interpreter/programIo';
import { CRuntimeError } from '../errors';

const LINE_FEED = 0x0a;
/** The size of a file's buffer on macOS, which decides when others see what a program writes without `fflush`. */
const BUFFER_SIZE = 4096;

/** What a `FILE *` points to. */
export interface Stream {
  /** Whether a read or a write failed, which `ferror` tells. */
  hasError: boolean;
  /** Where the stream reads, unless it only writes. */
  readonly input?: InputStream;
  /** Writes bytes, unless the stream only reads. */
  readonly write?: (bytes: Uint8Array) => void;
  flush(): void;
  close(): void;
}

export class StandardStream implements Stream {
  hasError = false;

  constructor(
    readonly input: InputStream | undefined,
    readonly write: ((bytes: Uint8Array) => void) | undefined
  ) {}

  flush(): void {}
  close(): void {}
}

/** Input as C reads it: bytes, to which `ungetc` gives some back. */
export class InputStream {
  /** Whether a read found the end of the input, which `feof` tells. */
  foundEnd = false;
  private buffer = new Uint8Array();
  private position = 0;

  constructor(private readonly readMore: (count: number) => Uint8Array) {}

  peek(count: number): Uint8Array {
    // macOS reads no further once it found the end, even if the file has grown, until `clearerr`.
    const needed = count - this.heldLength;
    const more = this.foundEnd || needed <= 0 ? undefined : this.readMore(Math.max(needed, BUFFER_SIZE));
    if (more && more.length > 0) {
      const unread = this.buffer.subarray(this.position);
      this.buffer = new Uint8Array(unread.length + more.length);
      this.buffer.set(unread);
      this.buffer.set(more, unread.length);
      this.position = 0;
    }
    return this.buffer.subarray(this.position);
  }

  /** The number of bytes the stream holds that the program has not read. */
  get heldLength(): number {
    return this.buffer.length - this.position;
  }

  discard(): void {
    this.position = this.buffer.length;
  }

  read(): number | undefined {
    if (this.peek(1).length > 0) return this.buffer[this.position++];
    this.foundEnd = true;
    return undefined;
  }

  /** Reads at most `count` bytes. */
  readBytes(count: number): Uint8Array {
    const bytes = this.peek(count).subarray(0, count);
    if (bytes.length < count) this.foundEnd = true;
    this.position += bytes.length;
    return bytes;
  }

  /** Reads through the next line feed, or `limit` bytes when it is farther. */
  readLine(limit: number): Uint8Array {
    const chunks: Uint8Array[] = [];
    let length = 0;
    while (length < limit) {
      const block = this.peek(1).subarray(0, limit - length);
      if (block.length === 0) {
        this.foundEnd = true;
        break;
      }
      const end = block.indexOf(LINE_FEED);
      const part = end === -1 ? block : block.subarray(0, end + 1);
      this.position += part.length;
      length += part.length;
      if (chunks.length === 0 && (end !== -1 || length === limit)) return part;
      chunks.push(part);
      if (end !== -1) break;
    }
    const line = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
      line.set(chunk, offset);
      offset += chunk.length;
    }
    return line;
  }

  skip(count: number): void {
    this.position += count;
  }

  unread(byte: number): void {
    if (this.position === 0) this.buffer = Uint8Array.from([byte, ...this.buffer]);
    else this.buffer[--this.position] = byte;
    this.foundEnd = false;
  }
}

export interface FileMode {
  canRead: boolean;
  canWrite: boolean;
  append: boolean;
  exclusive: boolean;
  /** Whether opening creates the file, or empties the one that exists unless it appends. */
  creates: boolean;
}

/** Reads the mode of `fopen` as macOS does, which ignores everything from the first letter it does not know. */
export function parseFileMode(text: string): FileMode | undefined {
  const [, kind, options] = /^([rwa])([+bex]*)/.exec(text) ?? [];
  if (kind === undefined) return undefined;
  const updates = options.includes('+');
  return {
    canRead: kind === 'r' || updates,
    canWrite: kind !== 'r' || updates,
    append: kind === 'a',
    exclusive: options.includes('x'),
    creates: kind !== 'r',
  };
}

export class FileStream implements Stream {
  hasError = false;
  readonly input?: InputStream;
  readonly write?: (bytes: Uint8Array) => void;
  private readonly handle: FileHandle;
  /** Where in the file the bytes after those that `input` holds, or the first of `unwritten`, are. */
  private offset = 0;
  private unwritten: Uint8Array[] = [];
  private unwrittenLength = 0;
  private lastOperation: 'read' | 'write' | undefined;

  constructor(
    io: ProgramIO,
    path: string,
    private readonly mode: FileMode
  ) {
    this.handle = io.files.openHandle(path, {
      read: mode.canRead,
      allowDirectory: false,
      write: mode.canWrite
        ? {
            create: mode.creates ? (mode.exclusive ? 'exclusive' : 'always') : 'never',
            truncate: mode.creates && !mode.append,
            append: false,
          }
        : undefined,
    }) as FileHandle;
    if (mode.append) this.offset = this.handle.byteLength;
    if (mode.canRead) this.input = new InputStream((count) => this.readMore(count));
    if (mode.canWrite) this.write = (bytes) => this.writeBytes(bytes);
  }

  /** The position that `ftell` gives, which is negative after `ungetc` at the start of the file. */
  get position(): number {
    return this.offset + this.unwrittenLength - (this.input?.heldLength ?? 0);
  }

  /** Moves to a position, telling whether it is one that a file has. */
  seek(distance: number, from: 'start' | 'current' | 'end'): boolean {
    this.flush();
    const base = from === 'start' ? 0 : from === 'current' ? this.position : this.handle.byteLength;
    if (base + distance < 0) return false;
    this.input?.discard();
    if (this.input) this.input.foundEnd = false;
    this.offset = base + distance;
    this.lastOperation = undefined;
    return true;
  }

  flush(): void {
    if (this.lastOperation !== 'write') return;
    this.writeOut(this.unwrittenLength);
    this.lastOperation = undefined;
  }

  close(): void {
    this.flush();
    this.handle.close();
  }

  private readMore(count: number): Uint8Array {
    if (this.lastOperation === 'write') throw switchError();
    this.lastOperation = 'read';
    const bytes = this.handle.readBytes(count, this.offset);
    this.offset += bytes.length;
    return bytes;
  }

  private writeBytes(bytes: Uint8Array): void {
    if (bytes.length === 0) return;
    if (this.lastOperation === 'read' && !this.input?.foundEnd) throw switchError();
    this.lastOperation = 'write';
    this.unwritten.push(bytes);
    this.unwrittenLength += bytes.length;
    if (this.unwrittenLength >= BUFFER_SIZE) this.writeOut(this.unwrittenLength - (this.unwrittenLength % BUFFER_SIZE));
  }

  private writeOut(length: number): void {
    const bytes = new Uint8Array(this.unwrittenLength);
    let at = 0;
    for (const part of this.unwritten) {
      bytes.set(part, at);
      at += part.length;
    }
    if (this.mode.append) this.offset = this.handle.byteLength;
    this.handle.seekBytes(this.offset);
    this.handle.writeBytes(bytes.subarray(0, length));
    this.offset += length;
    this.unwritten = [bytes.subarray(length)];
    this.unwrittenLength -= length;
  }
}

function switchError(): CRuntimeError {
  return new CRuntimeError(
    'custom',
    '同じファイルの読み込みと書き込みを切り替えるときは、間で fseek か rewind を呼んでください。'
  );
}
