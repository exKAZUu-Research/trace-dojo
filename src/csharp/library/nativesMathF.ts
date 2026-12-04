import { defineNatives, type NativeMethod } from '../natives';
import type { NamedType } from '../types';
import { CsStruct } from '../values';
import { fusedMultiplyAdd, scaleB } from './exactFloat';
import { mathMax, mathMin, roundEven } from './nativesCore';
import { fail, unsupportedCall } from './support';

/**
 * MathF, the single-precision Math, and the bit-level members of Math that it shares: each function computes as the host's double-precision one does and rounds the
 * result to the nearest float, which .NET's own single-precision functions give for all but rare last-bit cases.
 */

const MATHF = 'System.MathF';
const float = Math.fround;

const unary =
  (operation: (x: number) => number): NativeMethod =>
  (_call, _receiver, [x]) =>
    float(operation(x as number));
const binary =
  (operation: (x: number, y: number) => number): NativeMethod =>
  (_call, _receiver, [x, y]) =>
    float(operation(x as number, y as number));

const FLOAT_BITS = new DataView(new ArrayBuffer(4));

function bitsOf(x: number): number {
  FLOAT_BITS.setFloat32(0, x);
  return FLOAT_BITS.getInt32(0);
}

function fromBits(bits: number): number {
  FLOAT_BITS.setInt32(0, bits);
  return FLOAT_BITS.getFloat32(0);
}

/** The float next to `x` toward positive (`step` 1) or negative (`step` -1) infinity, as `BitIncrement` gives. */
function nextFloat(x: number, step: 1 | -1): number {
  if (Number.isNaN(x) || x === step * Number.POSITIVE_INFINITY) return x;
  if (x === 0) return step * fromBits(1);
  const bits = bitsOf(x);
  return fromBits(bits + (x > 0 === step > 0 ? 1 : -1));
}

/** The binary exponent of `x`, as .NET's `ILogB` gives, with its values for zero, infinity, and NaN. */
function iLogB(x: number): number {
  if (Number.isNaN(x) || x === 0) return x === 0 ? -2_147_483_648 : 2_147_483_647;
  if (!Number.isFinite(x)) return 2_147_483_647;
  const exponent = (bitsOf(x) >>> 23) & 0xff;
  if (exponent !== 0) return exponent - 127;
  // A subnormal's exponent is that of its highest set bit below the normal range.
  return -127 - Math.clz32(bitsOf(x) & 0x7f_ff_ff) + 9;
}

const POWERS_OF_TEN = [1, 10, 100, 1000, 10_000, 100_000, 1_000_000];
/** The magnitude from which every float is an integer, which `Round` with digits leaves as it is. */
const ROUND_LIMIT = 1e8;
const BELOW_HALF = nextFloat(0.5, -1);

/** A float rounded to an integer by a `MidpointRounding` mode, in float arithmetic as .NET's `MathF.Round` does. */
function roundByMode(x: number, mode: number): number {
  switch (mode) {
    case 0: {
      return roundEven(x);
    }
    case 1: {
      // .NET adds the float just below one half, so that a value just below a midpoint does not round up.
      return Math.trunc(float(x + Math.sign(x) * BELOW_HALF));
    }
    case 2: {
      return Math.trunc(x);
    }
    case 3: {
      return Math.floor(x);
    }
    case 4: {
      return Math.ceil(x);
    }
    default: {
      return fail('System.ArgumentException', `The value '${mode}' is not a valid MidpointRounding value.`, 'mode');
    }
  }
}

function roundDigits(x: number, digits: number, mode: number): number {
  if (digits < 0 || digits > 6)
    fail('System.ArgumentOutOfRangeException', 'Rounding digits must be between 0 and 6, inclusive.', 'digits');
  if (Math.abs(x) >= ROUND_LIMIT) return x;
  const power = POWERS_OF_TEN[digits];
  return float(roundByMode(float(x * power), mode) / power);
}

function magnitude(x: number, y: number, isMax: boolean): number {
  const [ax, ay] = [Math.abs(x), Math.abs(y)];
  if (Number.isNaN(x) || Number.isNaN(y)) return Number.NaN;
  if (ax === ay) return isMax ? mathMax(x, y) : mathMin(x, y);
  return isMax === ax > ay ? x : y;
}

const DOUBLE_BITS = new DataView(new ArrayBuffer(8));

/** The double next to `x` toward positive (`step` 1) or negative (`step` -1) infinity, as `Math.BitIncrement` gives. */
function nextDouble(x: number, step: 1 | -1): number {
  if (Number.isNaN(x) || x === step * Number.POSITIVE_INFINITY) return x;
  if (x === 0) return step * Number.MIN_VALUE;
  DOUBLE_BITS.setFloat64(0, x);
  const bits = DOUBLE_BITS.getBigInt64(0);
  DOUBLE_BITS.setBigInt64(0, bits + (x > 0 === step > 0 ? 1n : -1n));
  return DOUBLE_BITS.getFloat64(0);
}

/** The binary exponent of a double, as .NET's `Math.ILogB` gives, with its values for zero, infinity, and NaN. */
function doubleILogB(x: number): number {
  if (Number.isNaN(x) || x === 0) return x === 0 ? -2_147_483_648 : 2_147_483_647;
  if (!Number.isFinite(x)) return 2_147_483_647;
  DOUBLE_BITS.setFloat64(0, Math.abs(x));
  const bits = DOUBLE_BITS.getBigUint64(0);
  const exponent = Number(bits >> 52n);
  if (exponent !== 0) return exponent - 1023;
  // A subnormal's exponent is that of its highest set bit below the normal range.
  return bits.toString(2).length - 1 - 1074;
}

const MATH = 'System.Math';

defineNatives({
  [`${MATH}.BitDecrement`]: (_call, _receiver, [x]) => nextDouble(x as number, -1),
  [`${MATH}.BitIncrement`]: (_call, _receiver, [x]) => nextDouble(x as number, 1),
  [`${MATH}.ILogB`]: (_call, _receiver, [x]) => doubleILogB(x as number),
  [`${MATH}.MaxMagnitude`]: (_call, _receiver, [x, y]) => magnitude(x as number, y as number, true),
  [`${MATH}.MinMagnitude`]: (_call, _receiver, [x, y]) => magnitude(x as number, y as number, false),
  [`${MATH}.ScaleB`]: (_call, _receiver, [x, n]) => scaleB(x as number, n as number),
  [`${MATH}.SinCos`]: (call, _receiver, [x]) =>
    new CsStruct(call.method.returnType as NamedType, [Math.sin(x as number), Math.cos(x as number)]),
  // The estimates come from the processor's own instructions, whose precision differs between processors.
  [`${MATH}.ReciprocalEstimate`]: (call) => unsupportedCall(call, 'Math.ReciprocalEstimate'),
  [`${MATH}.ReciprocalSqrtEstimate`]: (call) => unsupportedCall(call, 'Math.ReciprocalSqrtEstimate'),
});

defineNatives({
  [`${MATHF}.Abs`]: unary(Math.abs),
  [`${MATHF}.Acos`]: unary(Math.acos),
  [`${MATHF}.Acosh`]: unary(Math.acosh),
  [`${MATHF}.Asin`]: unary(Math.asin),
  [`${MATHF}.Asinh`]: unary(Math.asinh),
  [`${MATHF}.Atan`]: unary(Math.atan),
  [`${MATHF}.Atan2`]: binary(Math.atan2),
  [`${MATHF}.Atanh`]: unary(Math.atanh),
  [`${MATHF}.BitDecrement`]: unary((x) => nextFloat(x, -1)),
  [`${MATHF}.BitIncrement`]: unary((x) => nextFloat(x, 1)),
  [`${MATHF}.Cbrt`]: unary(Math.cbrt),
  [`${MATHF}.Ceiling`]: unary(Math.ceil),
  [`${MATHF}.CopySign`]: binary((x, y) => Math.abs(x) * (Object.is(y, -0) || y < 0 ? -1 : 1)),
  [`${MATHF}.Cos`]: unary(Math.cos),
  [`${MATHF}.Cosh`]: unary(Math.cosh),
  [`${MATHF}.Exp`]: unary(Math.exp),
  [`${MATHF}.Floor`]: unary(Math.floor),
  [`${MATHF}.FusedMultiplyAdd`]: (_call, _receiver, [x, y, z]) =>
    fusedMultiplyAdd(x as number, y as number, z as number, true),
  [`${MATHF}.IEEERemainder`]: binary((x, y) => x - y * roundEven(x / y)),
  [`${MATHF}.ILogB`]: (_call, _receiver, [x]) => iLogB(x as number),
  [`${MATHF}.Log(float)`]: unary(Math.log),
  [`${MATHF}.Log(float, float)`]: binary((x, base) => Math.log(x) / Math.log(base)),
  [`${MATHF}.Log10`]: unary(Math.log10),
  [`${MATHF}.Log2`]: unary(Math.log2),
  [`${MATHF}.Max`]: binary(mathMax),
  [`${MATHF}.MaxMagnitude`]: binary((x, y) => magnitude(x, y, true)),
  [`${MATHF}.Min`]: binary(mathMin),
  [`${MATHF}.MinMagnitude`]: binary((x, y) => magnitude(x, y, false)),
  // IEEE 754's pow, which .NET follows, gives 1 for a base of 1 and for -1 to an infinite power, where JavaScript gives NaN.
  [`${MATHF}.Pow`]: binary((x, y) => (x === 1 || (x === -1 && !Number.isFinite(y) && !Number.isNaN(y)) ? 1 : x ** y)),
  // The estimates come from the processor's own instructions, whose precision differs between processors.
  [`${MATHF}.ReciprocalEstimate`]: (call) => unsupportedCall(call, 'MathF.ReciprocalEstimate'),
  [`${MATHF}.ReciprocalSqrtEstimate`]: (call) => unsupportedCall(call, 'MathF.ReciprocalSqrtEstimate'),
  [`${MATHF}.Round(float)`]: unary(roundEven),
  [`${MATHF}.Round(float, int)`]: (_call, _receiver, [x, digits]) => roundDigits(x as number, digits as number, 0),
  [`${MATHF}.Round(float, int, MidpointRounding)`]: (_call, _receiver, [x, digits, mode]) =>
    roundDigits(x as number, digits as number, mode as number),
  [`${MATHF}.Round(float, MidpointRounding)`]: (_call, _receiver, [x, mode]) =>
    float(roundByMode(x as number, mode as number)),
  [`${MATHF}.ScaleB`]: (_call, _receiver, [x, n]) => float((x as number) * 2 ** (n as number)),
  [`${MATHF}.Sign`]: (_call, _receiver, [x]) => {
    if (Number.isNaN(x))
      fail('System.ArithmeticException', 'Function does not accept floating point Not-a-Number values.');
    return Math.sign(x as number) || 0;
  },
  [`${MATHF}.Sin`]: unary(Math.sin),
  [`${MATHF}.SinCos`]: (call, _receiver, [x]) =>
    new CsStruct(call.method.returnType as NamedType, [float(Math.sin(x as number)), float(Math.cos(x as number))]),
  [`${MATHF}.Sinh`]: unary(Math.sinh),
  [`${MATHF}.Sqrt`]: unary(Math.sqrt),
  [`${MATHF}.Tan`]: unary(Math.tan),
  [`${MATHF}.Tanh`]: unary(Math.tanh),
  [`${MATHF}.Truncate`]: unary(Math.trunc),
});
