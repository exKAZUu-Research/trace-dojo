import { exactParts } from './floatFormat';

const DOUBLE_FORMAT = { bits: 53, minimum: -1022, maximum: 1023 };
const FLOAT_FORMAT = { bits: 24, minimum: -126, maximum: 127 };

/** `x * y + z` rounded once to a double, or to a float with `isFloat`, as C's `fma` and fused instructions compute. */
export function fma(x: number, y: number, z: number, isFloat = false): number {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return x * y + z;
  // The exact product of finite factors is finite, so an infinite addend decides the result even where `x * y` overflows.
  if (!Number.isFinite(z)) return z;
  // An exactly zero product needs no rounding, and nor does a double product with a zero addend: JavaScript's own
  // arithmetic gives these results, signed zeros included, without the costly exact sum.
  if (x === 0 || y === 0) return x * y + z;
  if (z === 0 && !isFloat) return x * y;
  const a = exactParts(x);
  const b = exactParts(y);
  const productExponent = a.exponent + b.exponent;
  const product = a.mantissa * b.mantissa * BigInt(Math.sign(x) * Math.sign(y));
  // Aligning the product to a zero addend's exponent would only widen the sum before rounding it back.
  if (z === 0) return scaleToFloat(product, productExponent, isFloat);
  const c = exactParts(z);
  const exponent = Math.min(productExponent, c.exponent);
  const addend = c.mantissa * BigInt(Math.sign(z));
  const sum = (product << BigInt(productExponent - exponent)) + (addend << BigInt(c.exponent - exponent));
  if (sum === 0n) return 0;
  return scaleToFloat(sum, exponent, isFloat);
}

/** `mantissa * 2 ** exponent` rounded once to a double, or to a float with `isFloat`, halves to even. */
export function scaleToFloat(mantissa: bigint, exponent: number, isFloat = false): number {
  return mantissa < 0n ? -roundBinary(-mantissa, 1n, exponent, isFloat) : roundBinary(mantissa, 1n, exponent, isFloat);
}

export function roundDecimalToFloat(whole: string, fraction: string, exponent: number): number {
  const digits = (whole + fraction).replace(/^0+/, '');
  if (!digits) return 0;
  const power = exponent - fraction.length;
  const decimalExponent = power + digits.length - 1;
  if (decimalExponent > 38) return Number.POSITIVE_INFINITY;
  if (decimalExponent < -46) return 0;
  const coefficient = BigInt(digits);
  return power < 0
    ? roundBinary(coefficient, 10n ** BigInt(-power), 0, true)
    : roundBinary(coefficient * 10n ** BigInt(power), 1n, 0, true);
}

// code-gauge-allow duplicateLines -- Quotient and square-root rounding share range guards but use different scaling and midpoint comparisons.
export function roundBinary(numerator: bigint, denominator: bigint, exponent: number, isFloat = false): number {
  if (numerator === 0n) return 0;
  const { bits, minimum: minimumExponent, maximum: maximumExponent } = isFloat ? FLOAT_FORMAT : DOUBLE_FORMAT;
  const e = ratioExponent(numerator, denominator);
  const total = e + exponent;
  if (total > maximumExponent) return Number.POSITIVE_INFINITY;
  const precision = Math.min(bits, bits + total - minimumExponent);
  if (total < minimumExponent - bits) return 0;
  const shift = precision - 1 - e;
  const scaledNumerator = shift >= 0 ? numerator << BigInt(shift) : numerator;
  const scaledDenominator = shift >= 0 ? denominator : denominator << BigInt(-shift);
  let quotient = scaledNumerator / scaledDenominator;
  const remainder = scaledNumerator % scaledDenominator;
  const twice = remainder * 2n;
  if (twice > scaledDenominator || (twice === scaledDenominator && (quotient & 1n) === 1n)) quotient++;
  const result = Number(quotient) * 2 ** (exponent - shift);
  return isFloat ? Math.fround(result) : result;
}

export function roundSquareRoot(numerator: bigint, denominator: bigint, exponent: number, isFloat = false): number {
  const { bits, minimum, maximum } = isFloat ? FLOAT_FORMAT : DOUBLE_FORMAT;
  const e = ratioExponent(numerator, denominator);
  const total = Math.floor((e + exponent) / 2);
  if (total > maximum) return Number.POSITIVE_INFINITY;
  if (total < minimum - bits) return 0;
  const unit = Math.max(total - bits + 1, minimum - bits + 1);
  const shift = exponent - 2 * unit;
  const top = shift >= 0 ? numerator << BigInt(shift) : numerator;
  const bottom = shift >= 0 ? denominator : denominator << BigInt(-shift);
  let root = integerSquareRoot(top / bottom);
  const midpoint = 2n * root + 1n;
  const difference = 4n * top - bottom * midpoint * midpoint;
  if (difference > 0n || (difference === 0n && (root & 1n) === 1n)) root++;
  const result = Number(root) * 2 ** unit;
  return isFloat ? Math.fround(result) : result;
}

function integerSquareRoot(value: bigint): bigint {
  if (value === 0n) return 0n;
  let root = 1n << BigInt(Math.ceil(value.toString(2).length / 2));
  for (;;) {
    const next = (root + value / root) / 2n;
    if (next >= root) return root;
    root = next;
  }
}

function ratioExponent(numerator: bigint, denominator: bigint): number {
  let exponent = numerator.toString(2).length - denominator.toString(2).length;
  if (
    (exponent >= 0 ? numerator : numerator << BigInt(-exponent)) <
    (exponent >= 0 ? denominator << BigInt(exponent) : denominator)
  )
    exponent--;
  return exponent;
}
