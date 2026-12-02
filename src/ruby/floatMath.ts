import { fma, scaleToFloat } from '../interpreter/binaryFloat';
import { exactParts } from '../interpreter/floatFormat';
import { floatDomainError, zeroDivisionError } from './errors';
import { integerBits, integerGcd } from './integerBudget';
import { rt } from './runtime';

export function floatFraction(value: number): { numerator: bigint | number; denominator: bigint } {
  if (!Number.isFinite(value)) return { numerator: value, denominator: 1n };
  const { mantissa, exponent } = dyadic(value);
  if (exponent >= 0) return { numerator: mantissa << BigInt(exponent), denominator: 1n };
  if (mantissa === 0n) return { numerator: 0n, denominator: 1n };
  let numerator = mantissa;
  let denominator = 1n << BigInt(-exponent);
  while (denominator > 1n && numerator % 2n === 0n) {
    numerator /= 2n;
    denominator /= 2n;
  }
  return { numerator, denominator };
}

export function frexpDouble(value: number): [number, number] {
  if (value === 0 || !Number.isFinite(value)) return [value, 0];
  const { mantissa, exponent } = dyadic(value);
  const width = (mantissa < 0n ? -mantissa : mantissa).toString(2).length;
  return [Number(mantissa) / 2 ** width, exponent + width];
}

export function ldexpDouble(value: number, exponent: number): number {
  if (value === 0 || !Number.isFinite(value)) return value;
  if (exponent > 2000) return value < 0 ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY;
  if (exponent < -2000) return value < 0 ? -0 : 0;
  const dyad = dyadic(value);
  return scaleToFloat(dyad.mantissa, dyad.exponent + exponent);
}

export function bigintRatio(numerator: bigint, denominator: bigint): number {
  if (denominator === 0n) return Number(numerator) / 0;
  if (numerator === 0n) return denominator < 0n ? -0 : 0;
  const gcd = integerGcd(numerator, denominator);
  const left = numerator / gcd;
  const right = denominator / gcd;
  const converted = Number(left);
  const numeratorFixnum = left >= -(1n << 62n) && left < 1n << 62n;
  const directDivisor = numeratorFixnum ? 1n << 53n : 1n << 62n;
  if (
    Number.isFinite(converted) &&
    (numeratorFixnum ? right > -directDivisor : right >= -directDivisor) &&
    right < directDivisor
  )
    return converted / Number(right);
  const exponent = integerBits(right) - 64;
  return scaledIntegerDivision(left, right >> BigInt(exponent), exponent);
}

export function integerFloatDivision(numerator: bigint, denominator: number): number {
  const converted = Number(numerator);
  if (Number.isFinite(converted) || Number.isNaN(denominator)) return converted / denominator;
  if (denominator === 0) throw zeroDivisionError();
  if (!Number.isFinite(denominator)) throw floatDomainError(String(denominator));
  const [fraction, exponent] = frexpDouble(denominator);
  return scaledIntegerDivision(numerator, BigInt(fraction * 2 ** 53), exponent - 53);
}

function scaledIntegerDivision(numerator: bigint, denominator: bigint, denominatorExponent: number): number {
  let exponent = integerBits(numerator) - 128;
  if (exponent > 32) exponent -= 32;
  else if (exponent > 0) exponent = 0;
  return ldexpDouble(Number((numerator >> BigInt(exponent)) / denominator), exponent - denominatorExponent);
}

export function floatStepCount(begin: number, end: number, step: number, exclusive = false): number {
  if (Number.isNaN(begin) || Number.isNaN(end) || Number.isNaN(step)) return Number.NaN;
  if (step === 0) return Number.POSITIVE_INFINITY;
  if (!Number.isFinite(step)) return step > 0 ? Number(begin <= end) : Number(begin >= end);
  let count = (end - begin) / step;
  const error = Math.min(
    0.5,
    ((Math.abs(begin) + Math.abs(end) + Math.abs(end - begin)) / Math.abs(step)) * Number.EPSILON
  );
  if (exclusive) {
    if (count <= 0) return 0;
    count = Math.floor(count + error) + 1;
    if (!Number.isSafeInteger(count) || error === 0.5) return count;
    const inside = (index: number): boolean =>
      step > 0 ? fma(index, step, begin) < end : fma(index, step, begin) > end;
    while (count > 0 && !inside(count - 1)) {
      rt().spend();
      count--;
    }
    while (Number.isSafeInteger(count) && inside(count)) {
      rt().spend();
      count++;
    }
    return count;
  } else {
    if (count < 0) return 0;
    count = Math.floor(count + error);
    const next = (count + 1) * step + begin;
    if ((begin < end && next <= end) || (begin > end && next >= end)) count++;
  }
  return count + 1;
}

function dyadic(value: number): { mantissa: bigint; exponent: number } {
  const { mantissa, exponent } = exactParts(value);
  return { mantissa: value < 0 ? -mantissa : mantissa, exponent };
}
