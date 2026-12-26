import { convertScalar } from '../arith';
import { DOUBLE, FLOAT, type FloatType, type IntName, type IntType, LDOUBLE, LONG } from '../types';
import { isSpaceByte, parseFloatPrefix, parseIntegerPrefix } from './numberParsing';
import { startsWithAt } from './support';

export const INTEGER_FORMAT_TYPES = new Map<string, readonly [IntName, IntName]>([
  ['', ['int', 'uint']],
  ['hh', ['schar', 'uchar']],
  ['h', ['short', 'ushort']],
  ['l', ['long', 'ulong']],
  ['ll', ['llong', 'ullong']],
  ['j', ['long', 'ulong']],
  ['z', ['long', 'ulong']],
  ['t', ['long', 'ulong']],
  ['q', ['llong', 'ullong']],
]);

/** The count `scanf` returns when it stops early, or undefined when it goes on to the next directive. */
type Stop = number | undefined;

export abstract class FormatScanner {
  position = 0;
  /** Whether macOS's `scanf` would have found the end of the input, after which `feof` is true. */
  foundEnd = false;
  private assigned = 0;
  private index = 0;

  constructor(
    private readonly input: Uint8Array,
    private readonly format: Uint8Array,
    private readonly spend: () => void
  ) {}

  protected abstract storeNumber(target: IntType | FloatType, value: number | bigint, negativeNaN?: boolean): void;
  protected abstract storeBytes(bytes: Uint8Array): void;
  protected abstract unsupported(conversion: string): never;
  protected validateConversion?(conversion: string, length: string): void;

  scan(): number {
    while (this.index < this.format.length) {
      const stop = this.directive();
      if (stop !== undefined) return stop;
    }
    return this.assigned;
  }

  private directive(): Stop {
    const { input, format } = this;
    const byte = format[this.index];
    if (isSpaceByte(byte)) {
      while (this.index < format.length && isSpaceByte(format[this.index])) this.index++;
      this.skipInputSpace();
      return undefined;
    }
    if (byte !== 0x25) {
      if (this.isAtEnd()) return this.inputFailure();
      if (input[this.position] !== byte) return this.assigned;
      this.position++;
      this.index++;
      return undefined;
    }
    this.index++;
    if (format[this.index] === 0x25) {
      this.skipInputSpace();
      if (this.isAtEnd()) return this.inputFailure();
      if (input[this.position] !== 0x25) return this.assigned;
      this.position++;
      this.index++;
      return undefined;
    }
    return this.conversion();
  }

  // code-gauge-allow functionCognitiveComplexity -- Suppression, field width, and conversion kind share the scanner cursor; helpers handle the individual conversions.
  private conversion(): Stop {
    const { format } = this;
    let suppress = false;
    if (format[this.index] === 0x2a) {
      suppress = true;
      this.index++;
    }
    let widthText = '';
    while (format[this.index] >= 0x30 && format[this.index] <= 0x39) {
      widthText += String.fromCodePoint(format[this.index++]);
    }
    const width = widthText ? Number(widthText) : undefined;
    const length =
      ['hh', 'h', 'll', 'l', 'j', 'z', 't', 'L', 'q'].find((modifier) => startsWithAt(format, this.index, modifier)) ??
      '';
    this.index += length.length;
    const conversion = String.fromCodePoint(format[this.index++] ?? 0);
    this.validateConversion?.(conversion, length);
    if (conversion === 'n') {
      if (!suppress) this.storeInteger(conversion, length, BigInt(this.position));
      return undefined;
    }
    if (conversion !== 'c' && conversion !== '[') this.skipInputSpace();
    if (this.isAtEnd()) return this.inputFailure();
    const limit = width ?? Number.POSITIVE_INFINITY;
    if ('diouxX'.includes(conversion)) return this.integer(conversion, length, limit, suppress);
    if ('feEgGaAF'.includes(conversion)) return this.float(length, limit, suppress);
    if (conversion === 's' || conversion === 'c' || conversion === '[') {
      return this.bytes(conversion, conversion === 'c' ? (width ?? 1) : limit, suppress);
    }
    return this.unsupported(conversion);
  }

  private integer(conversion: string, length: string, limit: number, suppress: boolean): Stop {
    const base =
      conversion === 'd' ? 10 : conversion === 'i' ? 0 : conversion === 'o' ? 8 : conversion === 'u' ? 10 : 16;
    const parsed = parseIntegerPrefix(this.input.subarray(this.position), base, limit, this.spend);
    if (parsed.length === 0) return this.assigned;
    this.position += parsed.length;
    this.isAtEnd();
    if (!suppress) {
      this.storeInteger(conversion, length, parsed.value);
      this.assigned++;
    }
    return undefined;
  }

  private storeInteger(conversion: string, length: string, value: bigint): void {
    const names = INTEGER_FORMAT_TYPES.get(length);
    if (!names) return this.unsupported(length + conversion);
    const target: IntType = { kind: 'int', name: names['din'.includes(conversion) ? 0 : 1] };
    this.storeNumber(target, convertScalar(value, LONG, target));
  }

  private float(length: string, limit: number, suppress: boolean): Stop {
    const parsed = parseFloatPrefix(this.input.subarray(this.position), limit);
    if (parsed.length === 0) return this.assigned;
    this.position += parsed.length;
    this.isAtEnd();
    if (!suppress) {
      const target = length === 'l' ? DOUBLE : length === 'L' ? LDOUBLE : FLOAT;
      this.storeNumber(target, target === FLOAT ? Math.fround(parsed.value) : parsed.value, parsed.isNegativeNaN);
      this.assigned++;
    }
    return undefined;
  }

  private bytes(conversion: 's' | 'c' | '[', max: number, suppress: boolean): Stop {
    const { input } = this;
    const accept =
      conversion === 's'
        ? (value: number): boolean => !isSpaceByte(value)
        : conversion === 'c'
          ? (): boolean => true
          : this.scanSet();
    const start = this.position;
    while (this.position < input.length && this.position - start < max && accept(input[this.position])) {
      this.position++;
    }
    if (this.position - start < max) this.isAtEnd();
    if (this.position === start) return this.assigned;
    if (!suppress) {
      const bytes = input.subarray(start, this.position);
      this.storeBytes(conversion === 'c' ? bytes : Uint8Array.from([...bytes, 0]));
      this.assigned++;
    }
    return undefined;
  }

  /** Reads the scan set of `%[` after its bracket, returning whether it accepts a byte. */
  private scanSet(): (byte: number) => boolean {
    const { format } = this;
    let negate = false;
    if (format[this.index] === 0x5e) {
      negate = true;
      this.index++;
    }
    const members = new Set<number>();
    let first = true;
    while (this.index < format.length && (format[this.index] !== 0x5d || first)) {
      const index = this.index;
      if (format[index] === 0x2d && !first && format[index + 1] !== 0x5d && index + 1 < format.length) {
        for (let value = format[index - 1]; value <= format[index + 1]; value++) members.add(value);
        this.index += 2;
      } else {
        members.add(format[this.index++]);
      }
      first = false;
    }
    this.index++;
    return (value) => members.has(value) !== negate;
  }

  private skipInputSpace(): void {
    while (this.position < this.input.length && isSpaceByte(this.input[this.position])) this.position++;
    this.isAtEnd();
  }

  /** Looks for another byte of input, noting when there is none. */
  private isAtEnd(): boolean {
    if (this.position < this.input.length) return false;
    this.foundEnd = true;
    return true;
  }

  private inputFailure(): number {
    return this.assigned > 0 ? this.assigned : -1;
  }
}
