import { defineNatives } from '../natives';
import type { NamedType } from '../types';
import { CsStruct } from '../values';
import { mathMax, mathMin } from './nativesCore';
import { unsupportedCall } from './support';

const MATH = 'System.Math';

defineNatives({
  [`${MATH}.BitDecrement`]: (_call, _receiver, [x]) => nextDouble(x as number, -1),
  [`${MATH}.BitIncrement`]: (_call, _receiver, [x]) => nextDouble(x as number, 1),
  [`${MATH}.ILogB`]: (_call, _receiver, [x]) => doubleILogB(x as number),
  [`${MATH}.MaxMagnitude`]: (_call, _receiver, [x, y]) => magnitude(x as number, y as number, true),
  [`${MATH}.MinMagnitude`]: (_call, _receiver, [x, y]) => magnitude(x as number, y as number, false),
  [`${MATH}.SinCos`]: (call, _receiver, [x]) =>
    new CsStruct(call.method.returnType as NamedType, [Math.sin(x as number), Math.cos(x as number)]),
  // The estimates come from the processor's own instructions, whose precision differs between processors.
  [`${MATH}.ReciprocalEstimate`]: (call) => unsupportedCall(call, 'Math.ReciprocalEstimate'),
  [`${MATH}.ReciprocalSqrtEstimate`]: (call) => unsupportedCall(call, 'Math.ReciprocalSqrtEstimate'),
});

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

function magnitude(x: number, y: number, isMax: boolean): number {
  const [ax, ay] = [Math.abs(x), Math.abs(y)];
  if (Number.isNaN(x) || Number.isNaN(y)) return Number.NaN;
  if (ax === ay) return isMax ? mathMax(x, y) : mathMin(x, y);
  return isMax === ax > ay ? x : y;
}
