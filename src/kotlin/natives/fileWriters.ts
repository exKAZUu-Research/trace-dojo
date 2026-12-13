import { encodeJvmText, type FileHandle, UTF8_ENCODER } from '../../interpreter/programIo';
import { utf8CodePointWidth } from '../../java/builtinIoSupport';
import type { Frame } from '../runtime';

/**
 * The maximum UTF-8 byte capacity of OpenJDK's OutputStreamWriter.
 */
const BUFFER_SIZE = 8192;

/** The buffer that the encoder of `OutputStreamWriter` starts with. */
const ENCODER_START = 512;

/**
 * The writer that `File.bufferedWriter()` builds, and that `File.printWriter()` wraps: a `BufferedWriter` over an
 * `OutputStreamWriter` over the file. Text reaches the file only when a buffer overflows, or at `flush` and `close`,
 * so a program that never closes its writer loses what it wrote, as on the JVM.
 */
export class BufferedFileWriter {
  private buffered = '';
  private encoded = '';
  private encodedBytes = 0;
  private encoderCapacity = ENCODER_START;
  /** A high surrogate that ended the text passed on, which the encoder holds for the low one, as StreamEncoder does. */
  private pendingHighSurrogate = '';
  private closed = false;

  constructor(
    private readonly handle: FileHandle,
    private readonly capacity: number
  ) {}

  get isClosed(): boolean {
    return this.closed;
  }

  /** `BufferedWriter.write(String)`, which fills its buffer and passes it on each time it is full. */
  write(frame: Frame, text: string): void {
    for (let offset = 0; offset < text.length;) {
      const end = offset + this.capacity - this.buffered.length;
      this.buffer(frame, text.slice(offset, end));
      offset = end;
      if (this.buffered.length >= this.capacity) this.passOnBuffered(frame);
    }
  }

  writeChars(frame: Frame, text: string): void {
    if (text.length < this.capacity) return this.write(frame, text);
    this.passOnBuffered(frame);
    this.encode(frame, text);
  }

  flush(frame: Frame): void {
    this.passOnBuffered(frame);
    this.passOnEncoded();
  }

  close(frame: Frame): void {
    if (this.closed) return;
    try {
      this.flush(frame);
      // Closing encodes a high surrogate no low one followed as `?`, as the JVM's UTF-8 encoder does.
      if (this.pendingHighSurrogate !== '') {
        this.pendingHighSurrogate = '';
        this.encoded += '?';
        this.passOnEncoded();
      }
    } finally {
      this.closed = true;
    }
  }

  private buffer(frame: Frame, text: string): void {
    frame.runtime.allocateString(frame, this.buffered.length + text.length, text.length);
    this.buffered += text;
  }

  /** OpenJDK's `StreamEncoder`, whose buffer grows, after passing on what it holds, when a write may encode to more. */
  private passOnBuffered(frame: Frame): void {
    if (this.buffered === '') return;
    this.encode(frame, this.buffered);
    this.buffered = '';
  }

  private encode(frame: Frame, characters: string): void {
    let whole = this.pendingHighSurrogate + characters;
    this.pendingHighSurrogate = /[\uD800-\uDBFF]$/u.test(whole) ? whole.slice(-1) : '';
    if (this.pendingHighSurrogate !== '') whole = whole.slice(0, -1);
    // A lone surrogate encodes as `?` in UTF-8 on the JVM, as the Java interpreter's file sink writes it.
    const text = encodeJvmText(whole);
    if (text === '') return;
    const wanted = Math.min(text.length * 3, BUFFER_SIZE);
    if (wanted > this.encoderCapacity) {
      this.passOnEncoded();
      this.encoderCapacity = wanted;
    }
    this.bufferEncoded(frame, text);
  }

  private bufferEncoded(frame: Frame, text: string): void {
    for (let offset = 0; offset < text.length;) {
      const start = offset;
      while (offset < text.length) {
        const point = text.codePointAt(offset) as number;
        const bytes = utf8CodePointWidth(point);
        if (this.encodedBytes + bytes > this.encoderCapacity) break;
        this.encodedBytes += bytes;
        offset += point > 0xff_ff ? 2 : 1;
      }
      frame.runtime.allocateString(frame, this.encoded.length + offset - start, offset - start);
      this.encoded += text.slice(start, offset);
      if (offset < text.length) this.passOnEncoded();
    }
  }

  private passOnEncoded(): void {
    if (this.encoded === '') return;
    this.handle.writeBytes(UTF8_ENCODER.encode(this.encoded));
    this.encoded = '';
    this.encodedBytes = 0;
  }
}
