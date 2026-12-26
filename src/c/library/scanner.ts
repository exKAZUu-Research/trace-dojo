import type { Value } from '../arith';
import { CRuntimeError } from '../errors';
import { type Runtime, storerOf } from '../runtime';
import { CHAR, type CType, DOUBLE, FLOAT, INT, INT_PROPERTIES, LONG, SHORT, typeName, ULONG } from '../types';
import { isSpaceByte, parseFloatPrefix, parseIntegerPrefix } from './numberParsing';
import { startsWithAt, writeBytes } from './support';

/** The type a `scanf` conversion stores through its pointer argument. */
// code-gauge-allow functionCognitiveComplexity -- The scanf length modifier and conversion jointly determine the destination type; keep that decision together.
function scanTarget(conversion: string, length: string): CType {
  if ('diouxXn'.includes(conversion)) {
    const signed = 'din'.includes(conversion);
    switch (length) {
      case 'hh': {
        return signed ? { kind: 'int', name: 'schar' } : { kind: 'int', name: 'uchar' };
      }
      case 'h': {
        return signed ? SHORT : { kind: 'int', name: 'ushort' };
      }
      case 'l':
      case 'll':
      case 'j':
      case 'z':
      case 't':
      case 'q': {
        return signed ? LONG : ULONG;
      }
      default: {
        return signed ? INT : { kind: 'int', name: 'uint' };
      }
    }
  }
  if ('feEgGaAF'.includes(conversion)) return length === 'l' || length === 'L' ? DOUBLE : FLOAT;
  return CHAR;
}

/** The count `scanf` returns when it stops early, or undefined when it goes on to the next directive. */
type Stop = number | undefined;

/** Reads the values a format describes from bytes, storing them through the pointer arguments. */
export class Scanner {
  /** The number of bytes read so far. */
  position = 0;
  /** Whether macOS's `scanf` would have found the end of the input, after which `feof` is true. */
  foundEnd = false;
  private assigned = 0;
  private argument = 0;
  private index = 0;

  constructor(
    private readonly runtime: Runtime,
    private readonly input: Uint8Array,
    private readonly format: Uint8Array,
    private readonly args: Value[],
    private readonly types: CType[]
  ) {}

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
    if (conversion === 'n') {
      if (!suppress) this.storeCount(length);
      return undefined;
    }
    if (conversion !== 'c' && conversion !== '[') this.skipInputSpace();
    if (this.isAtEnd()) return this.inputFailure();
    const limit = width ?? Number.POSITIVE_INFINITY;
    if ('diouxX'.includes(conversion)) return this.integer(conversion, length, limit, suppress);
    if ('feEgGaAF'.includes(conversion)) return this.float(conversion, length, limit, suppress);
    if (conversion === 's' || conversion === 'c' || conversion === '[') {
      return this.bytes(conversion, conversion === 'c' ? (width ?? 1) : limit, suppress);
    }
    throw new CRuntimeError('custom', `書式「%${conversion}」は、この採点環境の scanf では使えません。`);
  }

  private storeCount(length: string): void {
    const target = scanTarget('n', length) as Extract<CType, { kind: 'int' }>;
    storerOf(target)(
      this.runtime,
      this.nextPointer(target),
      INT_PROPERTIES[target.name].size === 8 ? BigInt(this.position) : this.position
    );
  }

  private integer(conversion: string, length: string, limit: number, suppress: boolean): Stop {
    const base =
      conversion === 'd' ? 10 : conversion === 'i' ? 0 : conversion === 'o' ? 8 : conversion === 'u' ? 10 : 16;
    const parsed = parseIntegerPrefix(this.input.subarray(this.position), base, limit, () => this.runtime.spend());
    if (parsed.length === 0) return this.assigned;
    this.position += parsed.length;
    this.isAtEnd();
    if (!suppress) {
      const target = scanTarget(conversion, length);
      const pointer = this.nextPointer(target);
      const size = INT_PROPERTIES[(target as Extract<CType, { kind: 'int' }>).name].size;
      const bits = BigInt(size * 8);
      const value = BigInt.asUintN(Number(bits), parsed.value);
      storerOf(target)(this.runtime, pointer, size === 8 ? value : Number(BigInt.asIntN(32, value)));
      this.assigned++;
    }
    return undefined;
  }

  private float(conversion: string, length: string, limit: number, suppress: boolean): Stop {
    const parsed = parseFloatPrefix(this.input.subarray(this.position), limit);
    if (parsed.length === 0) return this.assigned;
    this.position += parsed.length;
    this.isAtEnd();
    if (!suppress) {
      const target = scanTarget(conversion, length);
      storerOf(target)(
        this.runtime,
        this.nextPointer(target),
        target === FLOAT ? Math.fround(parsed.value) : parsed.value
      );
      this.assigned++;
    }
    return undefined;
  }

  /** Reads the bytes of `%s`, `%c`, or `%[`, at most `max` of them. */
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
      writeBytes(this.runtime, this.nextPointer(CHAR), conversion === 'c' ? bytes : Uint8Array.from([...bytes, 0]));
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

  private nextPointer(target: CType): number {
    if (this.argument >= this.args.length) throw new CRuntimeError('formatArgumentMissing');
    const type = this.types[this.argument];
    const value = this.args[this.argument++];
    if (type.kind !== 'pointer') throw new CRuntimeError('formatArgumentType');
    // `scanf("%s", &name)` passes a pointer to the whole array, which clang only warns about.
    const pointee = target === CHAR && type.to.kind === 'array' ? type.to.of : type.to;
    const sameSize =
      pointee.kind === target.kind &&
      (pointee.kind !== 'int' ||
        (target.kind === 'int' && INT_PROPERTIES[pointee.name].size === INT_PROPERTIES[target.name].size)) &&
      (pointee.kind !== 'float' ||
        (target.kind === 'float' && (pointee.name === 'float') === (target.name === 'float')));
    if (!sameSize && !(pointee.kind === 'void')) {
      throw new CRuntimeError('custom', `書式（%など）と引数の型（${typeName(type)}）が合いません。`);
    }
    return value as number;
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
