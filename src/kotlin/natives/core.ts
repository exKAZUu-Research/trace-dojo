import { countOneBits32, countTrailingZeroBits32 } from '../../interpreter/integerBits';
import { TURTLE_METHOD_NAMES, type TurtleState } from '../../interpreter/turtleWorld';
import { runtimeClassOf } from '../dispatch';
import { defaultToString, formatPrimitive, hashOf, identityHash, stringHash, stringOf, valueEquals } from '../format';
import {
  arithmeticOperation,
  type ArithmeticOperator,
  arithmeticResult,
  compareDoubles,
  compareNumbers,
  negate,
  NUMBER_OPERATOR_NAMES,
  type NumericKind,
  SIGNED_NUMBER_KINDS,
  step,
  toFloat,
  toInt32,
  UNSIGNED_NUMBER_KINDS,
  widen,
} from '../operators';
import { EXCEPTIONS } from '../prelude/runtimeTypes';
import type { Frame } from '../runtime';
import type { StringBuilderStorage } from '../stringBuilderStorage';
import type { PropertySymbol } from '../symbols';
import { Boxed, KObject, type PrimitiveKind, UNIT, type Value } from '../values';
import { defineNative, defineNativeProperty, libraryClass, newItems, throwError } from './registry';

/** Converts a number of one kind to another, as `toInt()`, `toLong()`, and their kin do. */
// code-gauge-allow functionNcss -- registers the natives of one class together, in the order the prelude declares them.
// code-gauge-allow functionCognitiveComplexity -- registers the natives of one class together, in the order the prelude declares them.
export function convertNumber(value: number | bigint, from: PrimitiveKind, to: PrimitiveKind): number | bigint {
  const asNumber = Number(value);
  switch (to) {
    case 'Long': {
      if (typeof value === 'bigint') return BigInt.asIntN(64, value);
      if (from === 'Double' || from === 'Float') return doubleToLong(asNumber);
      return BigInt(asNumber);
    }
    case 'ULong': {
      if (typeof value === 'bigint') return BigInt.asUintN(64, value);
      if (from === 'Double' || from === 'Float') return doubleToULong(asNumber);
      return BigInt.asUintN(64, BigInt(from === 'UInt' ? asNumber >>> 0 : asNumber));
    }
    case 'Double': {
      return asNumber;
    }
    case 'Float': {
      return toFloat(value);
    }
    case 'Int': {
      if (typeof value === 'bigint') return Number(BigInt.asIntN(32, value));
      if (from === 'Double' || from === 'Float') return doubleToInt(asNumber);
      return toInt32(asNumber);
    }
    case 'Short': {
      const int = convertNumber(value, from, 'Int') as number;
      return (int << 16) >> 16;
    }
    case 'Byte': {
      const int = convertNumber(value, from, 'Int') as number;
      return (int << 24) >> 24;
    }
    case 'Char': {
      return (convertNumber(value, from, 'Int') as number) & 0xff_ff;
    }
    case 'UInt': {
      if (typeof value === 'bigint') return Number(BigInt.asUintN(32, value));
      if (from === 'Double' || from === 'Float') return doubleToUInt(asNumber);
      return asNumber >>> 0;
    }
    case 'UShort': {
      return (convertNumber(value, from, 'Int') as number) & 0xff_ff;
    }
    case 'UByte': {
      return (convertNumber(value, from, 'Int') as number) & 0xff;
    }
  }
}

function doubleToInt(value: number): number {
  if (Number.isNaN(value)) return 0;
  if (value >= 2_147_483_647) return 2_147_483_647;
  if (value <= -2_147_483_648) return -2_147_483_648;
  return Math.trunc(value);
}

function doubleToLong(value: number): bigint {
  if (Number.isNaN(value)) return 0n;
  if (value >= 2 ** 63) return 2n ** 63n - 1n;
  if (value <= -(2 ** 63)) return -(2n ** 63n);
  return BigInt(Math.trunc(value));
}

function doubleToUInt(value: number): number {
  if (Number.isNaN(value) || value <= 0) return 0;
  if (value >= 4_294_967_295) return 4_294_967_295;
  return Math.trunc(value);
}

function doubleToULong(value: number): bigint {
  if (Number.isNaN(value) || value <= 0) return 0n;
  if (value >= 2 ** 64) return 2n ** 64n - 1n;
  return BigInt(Math.trunc(value));
}

const CONVERSIONS: [string, PrimitiveKind][] = [
  ['toDouble', 'Double'],
  ['toFloat', 'Float'],
  ['toLong', 'Long'],
  ['toInt', 'Int'],
  ['toShort', 'Short'],
  ['toByte', 'Byte'],
  ['toChar', 'Char'],
  ['toUInt', 'UInt'],
  ['toULong', 'ULong'],
  ['toUByte', 'UByte'],
  ['toUShort', 'UShort'],
];

function boxedEquals(kind: PrimitiveKind): (frame: Frame, receiver: Value, args: Value[]) => Value {
  return (_frame, receiver, [other]) => {
    if (!(other instanceof Boxed) || other.kind !== kind) return false;
    if (kind === 'Double' || kind === 'Float') return Object.is(receiver, other.value);
    return receiver === other.value;
  };
}

/** A range of the library, made directly as its constructor would make it. */
function range(name: string, first: Value, last: Value): Value {
  const cls = libraryClass(`kotlin.ranges.${name}`);
  const object = new KObject(cls);
  object.fields[0] = first;
  object.fields[1] = last;
  object.fields[2] = name === 'LongRange' ? 1n : 1;
  return object;
}

function defineOperatorMembers(): void {
  for (const kinds of [SIGNED_NUMBER_KINDS, UNSIGNED_NUMBER_KINDS]) {
    for (const kind of kinds) {
      for (const other of kinds) defineNumberPair(kind, other);
      const result = kind === 'Short' || kind === 'Byte' ? 'Int' : kind;
      if (!kind.startsWith('U'))
        defineNative(`kotlin.${kind}.unaryMinus()`, (_frame, receiver) => negate(result, receiver as number | bigint));
      defineNative(`kotlin.${kind}.inc()`, (_frame, receiver) => step(kind, receiver as number | bigint, 1));
      defineNative(`kotlin.${kind}.dec()`, (_frame, receiver) => step(kind, receiver as number | bigint, -1));
    }
  }
}

function defineNumberPair(kind: NumericKind, other: NumericKind): void {
  for (const [operator, name] of Object.entries(NUMBER_OPERATOR_NAMES) as [ArithmeticOperator, string][]) {
    const result = arithmeticResult(kind, other, operator) as NumericKind;
    const operation = arithmeticOperation(result, operator);
    defineNative(`kotlin.${kind}.${name}(${other})`, (frame, receiver, [argument]) =>
      operation(
        frame,
        widen(receiver as number | bigint, kind, result),
        widen(argument as number | bigint, other, result)
      )
    );
  }
  const common = arithmeticResult(kind, other, '+') as NumericKind;
  const isFloating = common === 'Double' || common === 'Float';
  defineNative(`kotlin.${kind}.compareTo(${other})`, (_frame, receiver, [argument]) => {
    const a = widen(receiver as number | bigint, kind, common);
    const b = widen(argument as number | bigint, other, common);
    return isFloating ? compareDoubles(a as number, b as number) : compareNumbers(a, b);
  });
}

function definePrimitives(): void {
  for (const kind of [...SIGNED_NUMBER_KINDS, ...UNSIGNED_NUMBER_KINDS, 'Char' as const]) {
    const prefix = `kotlin.${kind}`;
    for (const [name, to] of CONVERSIONS) {
      defineNative(`${prefix}.${name}()`, (_frame, receiver) => convertNumber(receiver as number | bigint, kind, to));
    }
    if (kind === 'Char') {
      defineNative(`${prefix}.compareTo(${kind})`, (_frame, receiver, [other]) =>
        compareNumbers(receiver as number | bigint, other as number | bigint)
      );
    }
    defineNative(`${prefix}.equals(Any?)`, boxedEquals(kind));
    defineNative(`${prefix}.hashCode()`, (frame, receiver) =>
      hashOf(frame, new Boxed(kind, receiver as number | bigint))
    );
    defineNative(`${prefix}.toString()`, (frame, receiver) => {
      const text = formatPrimitive(kind, receiver as number | bigint);
      frame.runtime.allocateString(frame, text.length);
      return text;
    });
  }
  defineNativeProperty('kotlin.Char.code', (_frame, receiver) => receiver as number);
  defineCharOperators();
  for (const kind of ['Int', 'Long', 'UInt', 'ULong'] as const) defineBits(kind);
  defineBitCounts();
  defineRanges();
  defineBooleans();
}

function defineBitCounts(): void {
  defineNative('kotlin.Int.countLeadingZeroBits()', (_frame, receiver) => Math.clz32(receiver as number));
  defineNative('kotlin.Long.countLeadingZeroBits()', (_frame, receiver) => {
    const bits = receiver as bigint;
    const high = Number(bits >> 32n);
    return high === 0 ? 32 + Math.clz32(Number(BigInt.asUintN(32, bits))) : Math.clz32(high);
  });
  defineNative('kotlin.Int.countOneBits()', (frame, receiver) => {
    frame.runtime.spend();
    return countOneBits32(receiver as number);
  });
  defineNative('kotlin.Long.countOneBits()', (frame, receiver) => {
    frame.runtime.spend(2);
    const bits = receiver as bigint;
    return countOneBits32(Number(BigInt.asUintN(32, bits))) + countOneBits32(Number(bits >> 32n));
  });
  defineNative('kotlin.Int.countTrailingZeroBits()', (frame, receiver) => {
    frame.runtime.spend();
    return countTrailingZeroBits32(receiver as number);
  });
  defineNative('kotlin.Long.countTrailingZeroBits()', (frame, receiver) => {
    frame.runtime.spend(2);
    const bits = receiver as bigint;
    const low = Number(BigInt.asUintN(32, bits));
    return low === 0 ? 32 + countTrailingZeroBits32(Number(bits >> 32n)) : countTrailingZeroBits32(low);
  });
}

function defineCharOperators(): void {
  const plus = arithmeticOperation('Char', '+');
  const minus = arithmeticOperation('Char', '-');
  defineNative('kotlin.Char.plus(Int)', (frame, receiver, [offset]) =>
    plus(frame, receiver as number, offset as number)
  );
  defineNative('kotlin.Char.minus(Int)', (frame, receiver, [offset]) =>
    minus(frame, receiver as number, offset as number)
  );
  defineNative('kotlin.Char.minus(Char)', (_frame, receiver, [other]) => (receiver as number) - (other as number));
  defineNative('kotlin.Char.inc()', (_frame, receiver) => step('Char', receiver as number, 1));
  defineNative('kotlin.Char.dec()', (_frame, receiver) => step('Char', receiver as number, -1));
}

// code-gauge-allow functionCognitiveComplexity -- each operator takes the 32-bit or 64-bit path in the same place.
function defineBits(kind: 'Int' | 'Long' | 'UInt' | 'ULong'): void {
  const isLong = kind.endsWith('Long');
  const unsigned = kind.startsWith('U');
  const prefix = `kotlin.${kind}`;
  const wrapLong = (value: bigint): bigint => (unsigned ? BigInt.asUintN(64, value) : BigInt.asIntN(64, value));
  const wrapInt = unsigned ? (value: number) => value >>> 0 : toInt32;
  const wrap = (value: bigint | number): Value => (isLong ? wrapLong(value as bigint) : wrapInt(value as number));
  defineNative(`${prefix}.and(${kind})`, (_frame, a, [b]) =>
    wrap(isLong ? (a as bigint) & (b as bigint) : (a as number) & (b as number))
  );
  defineNative(`${prefix}.or(${kind})`, (_frame, a, [b]) =>
    wrap(isLong ? (a as bigint) | (b as bigint) : (a as number) | (b as number))
  );
  defineNative(`${prefix}.xor(${kind})`, (_frame, a, [b]) =>
    wrap(isLong ? (a as bigint) ^ (b as bigint) : (a as number) ^ (b as number))
  );
  defineNative(`${prefix}.shl(Int)`, (_frame, a, [b]) =>
    wrap(isLong ? (a as bigint) << BigInt((b as number) & 63) : (a as number) << ((b as number) & 31))
  );
  defineNative(`${prefix}.shr(Int)`, (_frame, a, [b]) =>
    isLong
      ? (a as bigint) >> BigInt((b as number) & 63)
      : unsigned
        ? (a as number) >>> ((b as number) & 31)
        : (a as number) >> ((b as number) & 31)
  );
  if (!unsigned) {
    defineNative(`${prefix}.ushr(Int)`, (_frame, a, [b]) =>
      isLong
        ? BigInt.asIntN(64, BigInt.asUintN(64, a as bigint) >> BigInt((b as number) & 63))
        : toInt32((a as number) >>> ((b as number) & 31))
    );
  }
  defineNative(`${prefix}.inv()`, (_frame, a) => wrap(isLong ? ~(a as bigint) : ~(a as number)));
}

function defineRanges(): void {
  defineNative('kotlin.Int.rangeTo(Int)', (_frame, a, [b]) => range('IntRange', a, b));
  defineNative('kotlin.Int.rangeTo(Long)', (_frame, a, [b]) => range('LongRange', BigInt(a as number), b));
  defineNative('kotlin.Int.rangeUntil(Int)', (_frame, a, [b]) =>
    (b as number) <= -2_147_483_648 ? range('IntRange', 1, 0) : range('IntRange', a, (b as number) - 1)
  );
  defineNative('kotlin.Long.rangeTo(Long)', (_frame, a, [b]) => range('LongRange', a, b));
  defineNative('kotlin.Long.rangeTo(Int)', (_frame, a, [b]) => range('LongRange', a, BigInt(b as number)));
  defineNative('kotlin.Long.rangeUntil(Long)', (_frame, a, [b]) =>
    (b as bigint) <= -(2n ** 63n) ? range('LongRange', 1n, 0n) : range('LongRange', a, (b as bigint) - 1n)
  );
  defineNative('kotlin.Char.rangeTo(Char)', (_frame, a, [b]) => range('CharRange', a, b));
  defineNative('kotlin.Char.rangeUntil(Char)', (_frame, a, [b]) =>
    (b as number) <= 0 ? range('CharRange', 1, 0) : range('CharRange', a, (b as number) - 1)
  );
}

function defineBooleans(): void {
  defineNative('kotlin.Boolean.not()', (_frame, receiver) => receiver === false);
  defineNative('kotlin.Boolean.and(Boolean)', (_frame, a, [b]) => (a as boolean) && (b as boolean));
  defineNative('kotlin.Boolean.or(Boolean)', (_frame, a, [b]) => (a as boolean) || (b as boolean));
  defineNative('kotlin.Boolean.xor(Boolean)', (_frame, a, [b]) => a !== b);
  defineNative('kotlin.Boolean.compareTo(Boolean)', (_frame, a, [b]) => Number(a) - Number(b));
  defineNative('kotlin.Boolean.equals(Any?)', (_frame, a, [b]) => a === b);
  defineNative('kotlin.Boolean.hashCode()', (_frame, a) => (a ? 1231 : 1237));
  defineNative('kotlin.Boolean.toString()', (_frame, a) => (a ? 'true' : 'false'));
}

// code-gauge-allow functionNcss -- registers the natives of one class together, in the order the prelude declares them.
function defineAnyAndString(): void {
  defineNative('kotlin.Any.<init>()', () => UNIT);
  defineNative('kotlin.Any.equals(Any?)', (frame, receiver, [other]) => anyEquals(frame, receiver, other));
  defineNative('kotlin.Any.hashCode()', (_frame, receiver) => anyHash(receiver));
  defineNative('kotlin.Any.toString()', (frame, receiver) => {
    const text = defaultToString(receiver);
    frame.runtime.allocateString(frame, text.length);
    return text;
  });
  defineNativeProperty('kotlin.String.length', (_frame, receiver) => (receiver as string).length);
  defineNative('kotlin.String.get(Int)', (frame, receiver, [index]) => {
    const text = receiver as string;
    const position = index as number;
    if (position < 0 || position >= text.length) {
      return throwError(
        frame,
        'java.lang.StringIndexOutOfBoundsException',
        `Index ${position} out of bounds for length ${text.length}`
      );
    }
    // oxlint-disable-next-line unicorn/prefer-code-point -- Kotlin chars are UTF-16 code units.
    return text.charCodeAt(position);
  });
  defineNative('kotlin.String.subSequence(Int, Int)', (frame, receiver, [start, end]) =>
    substring(frame, receiver as string, start as number, end as number)
  );
  defineNative('kotlin.String.compareTo(String)', (_frame, receiver, [other]) =>
    compareStrings(receiver as string, other as string)
  );
  defineNative('kotlin.String.plus(Any?)', (frame, receiver, [other]) => {
    const text = (receiver as string) + stringOf(frame, other);
    frame.runtime.allocateString(frame, text.length);
    return text;
  });
  defineNative('kotlin.String.equals(Any?)', (_frame, receiver, [other]) => receiver === other);
  defineNative('kotlin.String.hashCode()', (frame, receiver) => stringHash(receiver as string, frame));
  defineNative('kotlin.String.toString()', (_frame, receiver) => receiver);
  defineNativeProperty('kotlin.Array.size', (_frame, receiver) => (receiver as KObject).items?.length ?? 0);
  defineNative('kotlin.Array.get(Int)', (frame, receiver, [index]) =>
    arrayItem(frame, receiver as KObject, index as number)
  );
  defineNative('kotlin.Array.set(Int, T)', (frame, receiver, [index, value]) => {
    const items = (receiver as KObject).items as Value[];
    checkArrayIndex(frame, items, index as number);
    items[index as number] = value;
    return UNIT;
  });
  defineNative('kotlin.Array.iterator()', (frame, receiver) => arrayIterator(frame, receiver as KObject));
}

function anyEquals(frame: Frame, receiver: Value, other: Value): boolean {
  if (receiver === other) return true;
  if (!(receiver instanceof KObject) || !(other instanceof KObject)) return false;
  const left = receiver.callableReference;
  const right = other.callableReference;
  if (!left || !right || left.declaration !== right.declaration || left.owner !== right.owner) return false;
  if (left.adaptation !== right.adaptation) return false;
  if (!left.binding || !right.binding) return left.binding === right.binding;
  return valueEquals(frame, left.binding.receiver, right.binding.receiver);
}

function anyHash(value: Value): number {
  const reference = value instanceof KObject ? value.callableReference : undefined;
  if (!reference) return identityHash(value);
  const { declaration, owner, adaptation } = reference;
  return toInt32(
    stringHash(`${owner?.kotlinName ?? declaration.packageName}.${declaration.name}`) +
      (adaptation ? stringHash(adaptation) : 0)
  );
}

/** `String.compareTo`, which compares UTF-16 code units, as Java's does. */
export function compareStrings(a: string, b: string): number {
  const length = Math.min(a.length, b.length);
  for (let index = 0; index < length; index++) {
    // oxlint-disable-next-line unicorn/prefer-code-point -- Java compares UTF-16 code units.
    const difference = a.charCodeAt(index) - b.charCodeAt(index);
    if (difference !== 0) return difference;
  }
  return a.length - b.length;
}

/** Reverses a string as `StringBuilder.reverse` does, which keeps each surrogate pair in order. */
export function reverseKeepingPairs(value: string): string {
  // oxlint-disable-next-line typescript/no-misused-spread -- Spreading splits at code points, which keeps surrogate pairs together as Java does.
  return [...value].toReversed().join('');
}

export function stringRangeError(frame: Frame, start: number, end: number, length: number): never {
  return throwError(
    frame,
    'java.lang.StringIndexOutOfBoundsException',
    `Range [${start}, ${end}) out of bounds for length ${length}`
  );
}

export function checkStringIndex(frame: Frame, position: number, length: number): void {
  if (position < 0 || position >= length) {
    throwError(
      frame,
      'java.lang.StringIndexOutOfBoundsException',
      `Index ${position} out of bounds for length ${length}`
    );
  }
}

export function substring(frame: Frame, text: string, start: number, end: number): string {
  checkStringRange(frame, start, end, text.length);
  frame.runtime.allocateString(frame, end - start);
  return text.slice(start, end);
}

export function builderSubstring(frame: Frame, storage: StringBuilderStorage, start: number, end: number): string {
  checkStringRange(frame, start, end, storage.length);
  const length = end - start;
  if (length === 0) return '';
  const available = storage.readableLength;
  if (end > available) {
    throwError(
      frame,
      'java.lang.StringIndexOutOfBoundsException',
      `Range [${start}, ${start} + ${length}) out of bounds for length ${available}`
    );
  }
  frame.runtime.allocateString(frame, length);
  return storage.text(start, end);
}

function checkStringRange(frame: Frame, start: number, end: number, length: number): void {
  if (start < 0 || end > length || start > end) stringRangeError(frame, start, end, length);
}

export function checkArrayIndex(frame: Frame, items: Value[], index: number): void {
  if (index < 0 || index >= items.length) {
    throwError(
      frame,
      'java.lang.ArrayIndexOutOfBoundsException',
      `Index ${index} out of bounds for length ${items.length}`
    );
  }
}

export function arrayItem(frame: Frame, array: KObject, index: number): Value {
  const items = array.items as Value[];
  checkArrayIndex(frame, items, index);
  return items[index];
}

/** An iterator over a list's or an array's items, which reads them as they are when it moves. */
export function arrayIterator(_frame: Frame, source: KObject, kind?: PrimitiveKind | 'Boolean'): KObject {
  const iterator = new KObject(libraryClass('kotlin.collections.ItemIterator'), 0);
  iterator.native = { source, kind, index: 0, expectedModCount: source.modCount };
  iterator.readOnlyCollection =
    source.readOnlyCollection || !source.cls.isSubclassOf(libraryClass('kotlin.collections.MutableList'));
  return iterator;
}

function defineThrowables(): void {
  const declarations = [
    ['kotlin', 'Throwable', undefined] as const,
    ...EXCEPTIONS.map((exception) => [exception[0], exception[1], exception[4]] as const),
  ];
  for (const [packageName, name, constructors] of declarations) {
    const key = `${packageName}.${name}.<init>`;
    if (constructors === 'inputLength') {
      defineNative(`${key}(Int)`, (_frame, instance, [length]) =>
        setThrowable(instance, `Input length = ${length as number}`, undefined)
      );
      continue;
    }
    defineNative(`${key}()`, (_frame, instance) => setThrowable(instance, undefined, undefined));
    if (constructors === 'empty') continue;
    defineNative(`${key}(String?)`, (_frame, instance, [message]) => setThrowable(instance, message, undefined));
    defineNative(`${key}(String?, Throwable?)`, (_frame, instance, [message, cause]) =>
      setThrowable(instance, message, cause)
    );
    defineNative(`${key}(Throwable?)`, (frame, instance, [cause]) =>
      setThrowable(instance, cause === undefined ? undefined : stringOf(frame, cause), cause)
    );
  }
  defineNativeProperty('kotlin.Throwable.message', (_frame, receiver) => throwableState(receiver).message);
  defineNativeProperty('kotlin.Throwable.cause', (_frame, receiver) => throwableState(receiver).cause);
  defineNative('kotlin.Throwable.toString()', (frame, receiver) => describeThrowable(frame, receiver));
  defineNative('kotlin.Throwable.printStackTrace()', (frame, receiver) => {
    frame.runtime.io.stderr.write(`${describeThrowable(frame, receiver)}\n`);
    return UNIT;
  });
}

function setThrowable(instance: Value, message: Value, cause: Value): Value {
  (instance as KObject).native = { message, cause };
  return UNIT;
}

function throwableState(value: Value): { message: Value; cause: Value } {
  return ((value as KObject).native ?? { message: undefined, cause: undefined }) as { message: Value; cause: Value };
}

/** `Throwable.toString()`: the class's binary name and the message, which may come from an overriding property. */
export function describeThrowable(frame: Frame, value: Value): string {
  const name = runtimeClassOf(value).qualifiedName;
  const messageProperty = libraryClass('kotlin.Throwable').members.get('message')?.[0];
  const message =
    messageProperty?.kind === 'property' ? readProperty(frame, messageProperty, value) : throwableState(value).message;
  const text = message === undefined ? name : `${name}: ${stringOf(frame, message)}`;
  frame.runtime.allocateString(frame, text.length);
  return text;
}

function readProperty(frame: Frame, property: PropertySymbol, receiver: Value): Value {
  const target = runtimeClassOf(receiver).dispatch(property);
  return (target.get as NonNullable<typeof target.get>)(frame, receiver);
}

function defineOutput(): void {
  defineNative('kotlin.io.println(Any?)', (frame, _receiver, [message]) => {
    frame.runtime.io.stdout.write(`${stringOf(frame, message)}\n`);
    return UNIT;
  });
  defineNative('kotlin.io.println()', (frame) => {
    frame.runtime.io.stdout.write('\n');
    return UNIT;
  });
  defineNative('kotlin.io.print(Any?)', (frame, _receiver, [message]) => {
    frame.runtime.io.stdout.write(stringOf(frame, message));
    return UNIT;
  });
  defineNative('java.lang.writeStream(Boolean, String)', (frame, _receiver, [isError, text]) => {
    (isError ? frame.runtime.io.stderr : frame.runtime.io.stdout).write(text as string);
    return UNIT;
  });
  defineNative('java.lang.writeStreamByte(Boolean, Int)', (frame, _receiver, [isError, byte]) => {
    const stream = isError ? frame.runtime.io.stderr : frame.runtime.io.stdout;
    stream.writeBytes(Uint8Array.of(byte as number));
    return UNIT;
  });
  defineNative('java.lang.runtimeClassName(Any)', (_frame, _receiver, [value]) => runtimeClassOf(value).qualifiedName);
  defineNativeProperty(
    'kotlin.reflect.PropertyReference.name',
    (_frame, receiver) => (receiver as KObject).native?.name as string
  );
}

const create = (frame: Frame, instance: Value, x: number, y: number, color: string | undefined): Value => {
  const created = frame.runtime.world.create(x, y, color);
  if ('error' in created) return throwError(frame, 'java.lang.RuntimeException', created.error);
  (instance as KObject).turtle = created;
  return UNIT;
};

const state = (receiver: Value): TurtleState => {
  const turtle = (receiver as KObject).turtle;
  if (!turtle) throw new Error('A turtle without its state');
  return turtle;
};

function defineTurtleMethods(names: readonly string[], run: (frame: Frame, turtle: TurtleState) => Value): void {
  for (const name of names) {
    defineNative(`tracedojo.Turtle.${name}()`, (frame, receiver) => {
      frame.runtime.spend();
      return run(frame, state(receiver));
    });
  }
}

const move =
  (sign: number) =>
  (frame: Frame, turtle: TurtleState): Value => {
    const error = frame.runtime.world.move(turtle, sign);
    if (error) throwError(frame, 'java.lang.RuntimeException', error);
    return UNIT;
  };

function defineTurtle(): void {
  defineNative('tracedojo.Turtle.<init>()', (frame, instance) => create(frame, instance, 0, 0, undefined));
  defineNative('tracedojo.Turtle.<init>(Int, Int)', (frame, instance, [x, y]) =>
    create(frame, instance, x as number, y as number, undefined)
  );
  defineNative('tracedojo.Turtle.<init>(Int, Int, String?)', (frame, instance, [x, y, color]) => {
    if (color === undefined) return throwError(frame, 'java.lang.RuntimeException', 'Invalid color: null');
    return create(frame, instance, x as number, y as number, color as string);
  });
  defineTurtleMethods(TURTLE_METHOD_NAMES.forward, move(1));
  defineTurtleMethods(TURTLE_METHOD_NAMES.backward, move(-1));
  defineTurtleMethods(TURTLE_METHOD_NAMES.turnRight, (frame, turtle) => {
    frame.runtime.world.turn(turtle, 1);
    return UNIT;
  });
  defineTurtleMethods(TURTLE_METHOD_NAMES.turnLeft, (frame, turtle) => {
    frame.runtime.world.turn(turtle, 3);
    return UNIT;
  });
  defineTurtleMethods(TURTLE_METHOD_NAMES.canMoveForward, (frame, turtle) => {
    frame.runtime.collectGarbage();
    return frame.runtime.world.canMoveForward(turtle);
  });
  defineTurtleMethods(TURTLE_METHOD_NAMES.isFrontPainted, (frame, turtle) =>
    frame.runtime.world.isFrontPainted(turtle)
  );
  defineTurtleMethods(TURTLE_METHOD_NAMES.remove, (frame, turtle) => {
    frame.runtime.world.remove(turtle);
    return UNIT;
  });
}

definePrimitives();
defineOperatorMembers();
defineAnyAndString();
defineThrowables();
defineOutput();
defineTurtle();

export { newItems };
