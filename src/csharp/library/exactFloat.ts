const SIGNIFICANT_BITS = 53;
/** The exponent of the smallest subnormal double. */
const MIN_EXPONENT = -1074;

/** `Math.FusedMultiplyAdd`: `a * b + c` computed exactly and rounded once to a double, as the fused instruction gives it. */
export function fusedMultiplyAdd(a: number, b: number, c: number): number {
  // The exact product of finite operands is finite, even one that rounds to infinity, so an infinite addend decides.
  if (!Number.isFinite(c) && Number.isFinite(a) && Number.isFinite(b)) return c;
  // A zero or non-finite operand leaves nothing that rounding the product first could change.
  if (a === 0 || b === 0 || !Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(c)) return a * b + c;
  const [aMantissa, aExponent] = exactParts(a);
  const [bMantissa, bExponent] = exactParts(b);
  const [cMantissa, cExponent] = exactParts(c);
  const productExponent = aExponent + bExponent;
  const exponent = Math.min(productExponent, cExponent);
  const sum =
    ((aMantissa * bMantissa) << BigInt(productExponent - exponent)) + (cMantissa << BigInt(cExponent - exponent));
  // An exact cancellation gives +0 when rounding to nearest (IEEE 754 §6.3).
  if (sum === 0n) return 0;
  return roundExact(sum, exponent);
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

/** `mantissa * 2^exponent` rounded to the nearest double, ties to even, or to infinity past its range. */
function roundExact(mantissa: bigint, exponent: number): number {
  const sign = mantissa < 0n ? -1 : 1;
  const magnitude = mantissa < 0n ? -mantissa : mantissa;
  const length = magnitude.toString(2).length;
  const lowest = Math.max(exponent + length - SIGNIFICANT_BITS, MIN_EXPONENT);
  const shift = lowest - exponent;
  if (shift <= 0) return sign * Number(magnitude) * 2 ** exponent;
  let kept = magnitude >> BigInt(shift);
  const rest = magnitude - (kept << BigInt(shift));
  const half = 1n << BigInt(shift - 1);
  if (rest > half || (rest === half && (kept & 1n) === 1n)) kept += 1n;
  // `kept` has at most 53 bits and 2^lowest is a double, so the product is exact, or infinite past the range.
  return sign * Number(kept) * 2 ** lowest;
}
