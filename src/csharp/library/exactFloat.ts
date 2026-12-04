/** The precision and smallest exponent of a binary floating-point format, whose results are rounded to it. */
interface FloatFormat {
  significantBits: number;
  /** The exponent of the format's smallest subnormal value. */
  minExponent: number;
}

const DOUBLE: FloatFormat = { significantBits: 53, minExponent: -1074 };
const SINGLE: FloatFormat = { significantBits: 24, minExponent: -149 };

/**
 * `Math.FusedMultiplyAdd`: `a * b + c` computed exactly and rounded once to a double, or with `isSingle` to a float,
 * as the processor's fused instruction gives it.
 */
export function fusedMultiplyAdd(a: number, b: number, c: number, isSingle = false): number {
  // The exact product of finite operands is finite, even one that rounds to infinity, so an infinite addend decides.
  if (!Number.isFinite(c) && Number.isFinite(a) && Number.isFinite(b)) return c;
  // A zero or non-finite operand leaves nothing that rounding the product first could change; a product that only
  // rounds to zero or to infinity is computed exactly, as it keeps its sign or may cancel with the addend.
  if (a === 0 || b === 0 || !Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(c)) {
    const value = a * b + c;
    return isSingle ? Math.fround(value) : value;
  }
  const [aMantissa, aExponent] = exactParts(a);
  const [bMantissa, bExponent] = exactParts(b);
  const [cMantissa, cExponent] = exactParts(c);
  const productExponent = aExponent + bExponent;
  const exponent = Math.min(productExponent, cExponent);
  const sum =
    ((aMantissa * bMantissa) << BigInt(productExponent - exponent)) + (cMantissa << BigInt(cExponent - exponent));
  // An exact cancellation gives +0 when rounding to nearest (IEEE 754 §6.3).
  if (sum === 0n) return 0;
  const rounded = roundExact(sum, exponent, isSingle ? SINGLE : DOUBLE);
  // A float rounded to 24 bits is exact as a float, except past the float's range, where it becomes an infinity.
  return isSingle ? Math.fround(rounded) : rounded;
}

/** A finite double as an integer mantissa and a power of two, exactly. */
function exactParts(value: number): [bigint, number] {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value);
  const bits = view.getBigUint64(0);
  const biased = Number((bits >> 52n) & 0x7_ffn);
  const fraction = bits & 0xf_ff_ff_ff_ff_ff_ffn;
  const mantissa = biased === 0 ? fraction : fraction | (1n << 52n);
  const exponent = (biased === 0 ? 1 : biased) - 1075;
  return [bits >> 63n === 1n ? -mantissa : mantissa, exponent];
}

/** `mantissa * 2^exponent` rounded to the nearest value of a format, ties to even, or to infinity past its range. */
function roundExact(mantissa: bigint, exponent: number, format: FloatFormat): number {
  const sign = mantissa < 0n ? -1 : 1;
  const magnitude = mantissa < 0n ? -mantissa : mantissa;
  const length = magnitude.toString(2).length;
  const lowest = Math.max(exponent + length - format.significantBits, format.minExponent);
  const shift = lowest - exponent;
  if (shift <= 0) return sign * Number(magnitude) * 2 ** exponent;
  let kept = magnitude >> BigInt(shift);
  const rest = magnitude - (kept << BigInt(shift));
  const half = 1n << BigInt(shift - 1);
  if (rest > half || (rest === half && (kept & 1n) === 1n)) kept += 1n;
  // Multiplying by 2^lowest in steps keeps the factor finite, and is exact up to the format's largest value.
  return sign * scaleB(Number(kept), lowest);
}

/**
 * `Math.ScaleB`: `x * 2^n` rounded once, scaling in steps whose factors stay finite and normal, as .NET's port of musl's
 * `scalbn` does.
 */
export function scaleB(x: number, n: number): number {
  let value = x;
  let count = n;
  for (let step = 0; step < 2 && count > 1023; step++) {
    value *= 2 ** 1023;
    count -= 1023;
  }
  for (let step = 0; step < 2 && count < -1022; step++) {
    // Each step stops 53 bits above the subnormals, so only the last multiplication rounds.
    value *= 2 ** (-1022 + 53);
    count += 1022 - 53;
  }
  return value * 2 ** Math.min(Math.max(count, -1022), 1023);
}
