import { type Culture, providerCulture } from '../cultures';
import { CsDecimal } from '../decimal';
import { formatNumber } from '../format';
import { defineNatives, type NativeCall, type NativeMethod } from '../natives';
import { primitiveHash, unboxed } from '../objects';
import type { NamedType } from '../types';
import { CsStruct, freshString, stringText, type Value } from '../values';
import { checkIntegerStyles, NumberStyles, parseIntegerText } from './numberParsing';
import { fail, failNegative, failNull, libraryType, refOf, unsupportedCall } from './support';

const BIG = 'System.Numerics.BigInteger';

/** The size past which a number would take the host's memory rather than the run's budget. */
const MAX_BITS = 4_000_000;

export function isBigInteger(value: Value): value is CsStruct {
  return value instanceof CsStruct && value.type.symbol.fullName === BIG;
}

function bigOf(value: unknown): bigint {
  return (value as CsStruct).fields[0] as bigint;
}

/** A `BigInteger`, whose making is charged by the words it holds. */
function newBig(call: NativeCall, value: bigint): CsStruct {
  if (value > 0xff_ff_ff_ff_ff_ff_ffn || value < -0xff_ff_ff_ff_ff_ff_ffn) {
    const bits = bitLength(value);
    checkSize(call, bits);
    call.frame.runtime.spend(Math.ceil(bits / 4096));
  }
  return new CsStruct(libraryType(call, BIG), [value]);
}

function bitLength(value: bigint): number {
  const digits = (value < 0n ? -value : value).toString(16);
  return digits.length * 4 - Math.clz32(Number.parseInt(digits[0], 16)) + 28;
}

/** Charges work in proportion to the product of two sizes, and rejects a result of too many bits. */
function chargeWork(call: NativeCall, left: number, right: number, resultBits: number): void {
  checkSize(call, resultBits);
  call.frame.runtime.spend(Math.floor((left * right) / 4096 / 64));
}

function checkSize(call: NativeCall, bits: number): void {
  if (bits > MAX_BITS) unsupportedCall(call, `${MAX_BITS} ビットを超える BigInteger`);
}

function multiplied(call: NativeCall, a: bigint, b: bigint): bigint {
  const [left, right] = [bitLength(a), bitLength(b)];
  chargeWork(call, left, right, left + right);
  return a * b;
}

function divided(call: NativeCall, a: bigint, b: bigint): { quotient: bigint; remainder: bigint } {
  if (b === 0n) fail('System.DivideByZeroException', 'Attempted to divide by zero.');
  chargeWork(call, bitLength(a), bitLength(b), 0);
  return { quotient: a / b, remainder: a % b };
}

function power(call: NativeCall, base: bigint, exponent: number): bigint {
  if (exponent < 0) failNegative(call, 'exponent', exponent);
  if (base === 0n || base === 1n || base === -1n) return base ** BigInt(exponent === 0 ? 0 : 2 - (exponent % 2));
  const bits = bitLength(base) * exponent;
  chargeWork(call, bits, bits, bits);
  return base ** BigInt(exponent);
}

function modularPower(call: NativeCall, base: bigint, exponent: bigint, modulus: bigint): bigint {
  if (exponent < 0n) failNegative(call, 'exponent', exponent);
  if (modulus === 0n) fail('System.DivideByZeroException', 'Attempted to divide by zero.');
  const bits = bitLength(modulus);
  let result = 1n % modulus;
  let factor = base % modulus;
  for (let rest = exponent; rest > 0n; rest >>= 1n) {
    call.frame.runtime.spend();
    chargeWork(call, bits, bits, 0);
    if (rest & 1n) result = (result * factor) % modulus;
    factor = (factor * factor) % modulus;
  }
  return result;
}

function greatestCommonDivisor(call: NativeCall, left: bigint, right: bigint): bigint {
  let [a, b] = [absolute(left), absolute(right)];
  while (b !== 0n) {
    call.frame.runtime.spend();
    [a, b] = [b, divided(call, a, b).remainder];
  }
  return a;
}

function absolute(value: bigint): bigint {
  return value < 0n ? -value : value;
}

/** A shift left by an amount, which a negative one makes a shift right. */
function shifted(call: NativeCall, value: bigint, amount: number): bigint {
  if (value !== 0n && amount > 0) chargeWork(call, 1, 1, bitLength(value) + amount);
  return value << BigInt(amount);
}

/** .NET's logarithm, from the highest 64 bits of a number that a double may not hold. */
function logarithm(value: bigint, base: number): number {
  if (value < 0n || base === 1) return Number.NaN;
  if (base === Number.POSITIVE_INFINITY) return value === 1n ? 0 : Number.NaN;
  if (base === 0 && value !== 1n) return Number.NaN;
  const extra = Math.max(bitLength(value) - 64, 0);
  const inBase = (operand: number): number =>
    base === Math.E ? Math.log(operand) : Math.log(operand) / Math.log(base);
  const top = inBase(Number(value >> BigInt(extra)));
  return extra === 0 ? top : top + extra / Math.log2(base);
}

function ofDouble(call: NativeCall, value: number): CsStruct {
  if (Number.isNaN(value)) fail('System.OverflowException', 'The value is not a number.');
  if (!Number.isFinite(value)) fail('System.OverflowException', 'BigInteger cannot represent infinity.');
  return newBig(call, BigInt(Math.trunc(value)));
}

function ofDecimal(call: NativeCall, value: CsDecimal): CsStruct {
  const magnitude = value.coefficient / 10n ** BigInt(value.scale);
  return newBig(call, value.isNegative ? -magnitude : magnitude);
}

function ofNumber(call: NativeCall, value: unknown): CsStruct {
  if (value instanceof CsDecimal) return ofDecimal(call, value);
  return typeof value === 'bigint' ? newBig(call, value) : ofDouble(call, value as number);
}

/** The ranges of the integral types that a `BigInteger` converts to, and the names in their overflow messages. */
const INTEGRAL_TARGETS: Record<string, { bits: number; isSigned: boolean; name?: string }> = {
  sbyte: { bits: 8, isSigned: true },
  byte: { bits: 8, isSigned: false },
  short: { bits: 16, isSigned: true },
  ushort: { bits: 16, isSigned: false },
  char: { bits: 16, isSigned: false },
  int: { bits: 32, isSigned: true, name: 'an Int32' },
  uint: { bits: 32, isSigned: false },
  long: { bits: 64, isSigned: true, name: 'an Int64' },
  ulong: { bits: 64, isSigned: false },
};

/** `(int)big`, `(double)big`, and the like, or a number converted to a `BigInteger`. */
const converted: NativeMethod = (call, _receiver, [operand]) => {
  if (!isBigInteger(operand as Value)) return ofNumber(call, operand);
  const value = bigOf(operand);
  const target = (call.method.returnType as NamedType).symbol.special as string;
  if (target === 'double') return Number(value);
  if (target === 'float') return Math.fround(Number(value));
  if (target === 'decimal') {
    if (bitLength(value) > 96) overflow('a Decimal');
    return CsDecimal.fromBigInt(value);
  }
  const { bits, isSigned, name } = INTEGRAL_TARGETS[target];
  if ((isSigned ? BigInt.asIntN(bits, value) : BigInt.asUintN(bits, value)) !== value) overflow(name);
  return bits === 64 ? value : Number(value);
};

function overflow(name: string | undefined): never {
  fail(
    'System.OverflowException',
    name ? `Value was either too large or too small for ${name}.` : 'Arithmetic operation resulted in an overflow.'
  );
}

/** The text of a `BigInteger` in a format, where `G` and `R` give every digit as `D` does. */
export function formatBigInteger(
  call: Pick<NativeCall, 'frame'>,
  value: CsStruct,
  format: string | undefined,
  culture: Culture
): string {
  const big = bigOf(value);
  const { runtime } = call.frame;
  runtime.allocateString(Math.ceil(bitLength(big) * 0.302));
  const specifier = /^([A-Za-z])(\d*)$/.exec(format ?? '');
  if (specifier && /[GRgr]/.test(specifier[1])) return formatNumber(big, 'integer', `D${specifier[2]}`, culture);
  if (specifier && /[Xx]/.test(specifier[1])) return hexText(big, specifier[1] === 'x', Number(specifier[2]));
  return formatNumber(big, 'integer', format, culture);
}

/** The two's complement digits of a number, as few as show its sign in the highest bit. */
function hexText(value: bigint, isLower: boolean, minimum: number): string {
  const digits = Math.floor(bitLength(value < 0n ? -value - 1n : value) / 4) + 1;
  const shown =
    value === 0n
      ? '0'
      : BigInt.asUintN(digits * 4, value)
          .toString(16)
          .padStart(digits, '0');
  const text = shown.padStart(minimum, value < 0n ? 'f' : '0');
  return isLower ? text : text.toUpperCase();
}

function parsed(call: NativeCall, args: unknown[]): bigint | undefined {
  const argument = (name: string): Value =>
    args[call.method.parameters.findIndex((parameter) => parameter.name === name)] as Value;
  const styles = (argument('style') as number | undefined) ?? NumberStyles.Integer;
  checkIntegerStyles(styles);
  const written = argument('value');
  if (written === undefined) return undefined;
  const text = stringText(written as string);
  const { runtime } = call.frame;
  runtime.allocateString(text.length);
  const result = parseIntegerText(text, styles, providerCulture(runtime, argument('provider'), 'number'), undefined);
  return typeof result === 'bigint' ? result : undefined;
}

const binary =
  (operate: (call: NativeCall, a: bigint, b: bigint) => bigint): NativeMethod =>
  (call, _receiver, [a, b]) =>
    newBig(call, operate(call, bigOf(a), bigOf(b)));

const unary =
  (operate: (value: bigint) => bigint): NativeMethod =>
  (call, _receiver, [value]) =>
    newBig(call, operate(bigOf(value)));

const comparison =
  (test: (a: bigint, b: bigint) => boolean): NativeMethod =>
  (_call, _receiver, [a, b]) =>
    test(bigOf(a), bigOf(b));

const compared = (a: bigint, b: bigint): number => (a < b ? -1 : a > b ? 1 : 0);

const add = binary((_call, a, b) => a + b);
const subtract = binary((_call, a, b) => a - b);
const multiply = binary(multiplied);
const divide = binary((call, a, b) => divided(call, a, b).quotient);
const remainder = binary((call, a, b) => divided(call, a, b).remainder);
const negate = unary((value) => -value);

defineNatives({
  [`${BIG}..ctor`]: (call, receiver, [value]) => {
    (receiver as CsStruct).fields[0] = bigOf(ofNumber(call, value));
    return;
  },
  [`${BIG}.get_Zero`]: (call) => newBig(call, 0n),
  [`${BIG}.get_One`]: (call) => newBig(call, 1n),
  [`${BIG}.get_MinusOne`]: (call) => newBig(call, -1n),
  [`${BIG}.get_IsZero`]: (_call, receiver) => bigOf(receiver) === 0n,
  [`${BIG}.get_IsOne`]: (_call, receiver) => bigOf(receiver) === 1n,
  [`${BIG}.get_IsEven`]: (_call, receiver) => bigOf(receiver) % 2n === 0n,
  [`${BIG}.get_IsPowerOfTwo`]: (_call, receiver) => {
    const value = bigOf(receiver);
    return value > 0n && (value & (value - 1n)) === 0n;
  },
  [`${BIG}.get_Sign`]: (_call, receiver) => compared(bigOf(receiver), 0n),
  [`${BIG}.Add`]: add,
  [`${BIG}.Subtract`]: subtract,
  [`${BIG}.Multiply`]: multiply,
  [`${BIG}.Divide`]: divide,
  [`${BIG}.Remainder`]: remainder,
  [`${BIG}.Negate`]: negate,
  [`${BIG}.Abs`]: unary(absolute),
  [`${BIG}.DivRem(BigInteger, BigInteger, BigInteger)`]: (call, _receiver, [a, b, out]) => {
    const result = divided(call, bigOf(a), bigOf(b));
    refOf(out as Value).set(newBig(call, result.remainder));
    return newBig(call, result.quotient);
  },
  [`${BIG}.DivRem(BigInteger, BigInteger)`]: (call, _receiver, [a, b]) => {
    const result = divided(call, bigOf(a), bigOf(b));
    return new CsStruct(call.method.returnType as NamedType, [
      newBig(call, result.quotient),
      newBig(call, result.remainder),
    ]);
  },
  [`${BIG}.Pow`]: (call, _receiver, [value, exponent]) => newBig(call, power(call, bigOf(value), exponent as number)),
  [`${BIG}.ModPow`]: (call, _receiver, [value, exponent, modulus]) =>
    newBig(call, modularPower(call, bigOf(value), bigOf(exponent), bigOf(modulus))),
  [`${BIG}.GreatestCommonDivisor`]: binary(greatestCommonDivisor),
  [`${BIG}.Max`]: binary((_call, a, b) => (a < b ? b : a)),
  [`${BIG}.Min`]: binary((_call, a, b) => (a <= b ? a : b)),
  [`${BIG}.Compare`]: (_call, _receiver, [a, b]) => compared(bigOf(a), bigOf(b)),
  [`${BIG}.Log(BigInteger)`]: (_call, _receiver, [value]) => logarithm(bigOf(value), Math.E),
  [`${BIG}.Log(BigInteger, double)`]: (_call, _receiver, [value, base]) => logarithm(bigOf(value), base as number),
  [`${BIG}.Log10`]: (_call, _receiver, [value]) => logarithm(bigOf(value), 10),
  [`${BIG}.CompareTo`]: (_call, receiver, [other]) => {
    if (other === undefined) return 1;
    const value = unboxed(other as Value);
    if (!isBigInteger(value)) fail('System.ArgumentException', 'The parameter must be a BigInteger.', 'obj');
    return compared(bigOf(receiver), bigOf(value));
  },
  [`${BIG}.Equals`]: (_call, receiver, [other]) => {
    const value = unboxed(other as Value);
    return isBigInteger(value) && bigOf(receiver) === bigOf(value);
  },
  [`${BIG}.GetHashCode`]: (_call, receiver) => {
    const value = bigOf(receiver);
    return Number(BigInt.asIntN(32, value)) === Number(value) ? Number(value) : (primitiveHash(String(value)) ?? 0);
  },
  [`${BIG}.ToString`]: (call, receiver, args) => {
    const argument = (name: string): unknown =>
      args[call.method.parameters.findIndex((parameter) => parameter.name === name)];
    const format = argument('format') as Value;
    const culture = providerCulture(call.frame.runtime, argument('provider') as Value, 'number');
    return freshString(
      formatBigInteger(
        call,
        receiver as CsStruct,
        format === undefined ? undefined : stringText(format as string),
        culture
      )
    );
  },
  [`${BIG}.Parse`]: (call, _receiver, args) => {
    if (args[0] === undefined) failNull('value');
    const value = parsed(call, args);
    if (value === undefined) fail('System.FormatException', 'The value could not be parsed.');
    return newBig(call, value);
  },
  [`${BIG}.TryParse`]: (call, _receiver, args) => {
    const value = parsed(call, args);
    refOf(args.at(-1) as Value).set(newBig(call, value ?? 0n));
    return value !== undefined;
  },
  [`${BIG}.op_Implicit`]: converted,
  [`${BIG}.op_Explicit`]: converted,
  [`${BIG}.op_Addition`]: add,
  [`${BIG}.op_Subtraction`]: subtract,
  [`${BIG}.op_Multiply`]: multiply,
  [`${BIG}.op_Division`]: divide,
  [`${BIG}.op_Modulus`]: remainder,
  [`${BIG}.op_BitwiseAnd`]: binary((_call, a, b) => a & b),
  [`${BIG}.op_BitwiseOr`]: binary((_call, a, b) => a | b),
  [`${BIG}.op_ExclusiveOr`]: binary((_call, a, b) => a ^ b),
  [`${BIG}.op_LeftShift`]: (call, _receiver, [value, amount]) =>
    newBig(call, shifted(call, bigOf(value), amount as number)),
  [`${BIG}.op_RightShift`]: (call, _receiver, [value, amount]) =>
    newBig(call, shifted(call, bigOf(value), -(amount as number))),
  [`${BIG}.op_UnaryNegation`]: negate,
  [`${BIG}.op_UnaryPlus`]: (_call, _receiver, [value]) => value as Value,
  [`${BIG}.op_OnesComplement`]: unary((value) => ~value),
  [`${BIG}.op_Increment`]: unary((value) => value + 1n),
  [`${BIG}.op_Decrement`]: unary((value) => value - 1n),
  [`${BIG}.op_Equality`]: comparison((a, b) => a === b),
  [`${BIG}.op_Inequality`]: comparison((a, b) => a !== b),
  [`${BIG}.op_LessThan`]: comparison((a, b) => a < b),
  [`${BIG}.op_LessThanOrEqual`]: comparison((a, b) => a <= b),
  [`${BIG}.op_GreaterThan`]: comparison((a, b) => a > b),
  [`${BIG}.op_GreaterThanOrEqual`]: comparison((a, b) => a >= b),
});
