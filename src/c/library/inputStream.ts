import type { ProgramIO } from '../../interpreter/programIo';

const LINE_FEED = 0x0a;

/** Standard input as C reads it: bytes, to which `ungetc` gives some back. */
export class InputStream {
  /** Whether a read found the end of the input, which `feof` tells. */
  foundEnd = false;
  private loaded: Uint8Array | undefined;
  private position = 0;

  constructor(private readonly io: ProgramIO) {}

  get unreadBytes(): Uint8Array {
    return this.bytes.subarray(this.position);
  }

  read(): number | undefined {
    if (this.position < this.bytes.length) return this.bytes[this.position++];
    this.foundEnd = true;
    return undefined;
  }

  /** Reads at most `count` bytes. */
  readBytes(count: number): Uint8Array {
    const bytes = this.unreadBytes.subarray(0, count);
    if (bytes.length < count) this.foundEnd = true;
    this.position += bytes.length;
    return bytes;
  }

  /** Reads through the next line feed, or `limit` bytes when it is farther. */
  readLine(limit: number): Uint8Array {
    const lineFeed = this.unreadBytes.indexOf(LINE_FEED);
    return this.readBytes(lineFeed === -1 ? limit : Math.min(lineFeed + 1, limit));
  }

  skip(count: number): void {
    this.position += count;
  }

  unread(byte: number): void {
    if (this.position === 0) this.loaded = Uint8Array.from([byte, ...this.bytes]);
    else this.bytes[--this.position] = byte;
    this.foundEnd = false;
  }

  private get bytes(): Uint8Array {
    this.loaded ??= Uint8Array.from(this.io.stdin.readBytes(Number.POSITIVE_INFINITY));
    return this.loaded;
  }
}
