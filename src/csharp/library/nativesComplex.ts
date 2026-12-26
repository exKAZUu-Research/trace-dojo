import { fma } from '../../interpreter/binaryFloat';
import { type Culture, providerCulture } from '../cultures';
import { formatNumber } from '../format';
import { defineNatives, type NativeCall, type NativeMethod } from '../natives';
import { CsStruct, freshString, stringText, type Value } from '../values';
import { libraryType } from './support';

const COMPLEX = 'System.Numerics.Complex';

const add: NativeMethod = (call, _, [left, right]) => {
  const [a, b] = parts(left);
  const [c, d] = parts(right);
  return complex(call, a + c, b + d);
};

const subtract: NativeMethod = (call, _, [left, right]) => {
  const [a, b] = parts(left);
  const [c, d] = parts(right);
  return complex(call, a - c, b - d);
};

const multiply: NativeMethod = (call, _, [left, right]) => {
  const [a, b] = parts(left);
  const [c, d] = parts(right);
  return complex(call, a * c - b * d, b * c + a * d);
};

const divide: NativeMethod = (call, _, [left, right]) => {
  const [a, b] = parts(left);
  const [c, d] = parts(right);
  // Scaling by the larger component avoids squaring a large divisor.
  if (Math.abs(d) < Math.abs(c)) {
    const ratio = d / c;
    const denominator = c + d * ratio;
    return complex(call, (a + b * ratio) / denominator, (b - a * ratio) / denominator);
  }
  const ratio = c / d;
  const denominator = d + c * ratio;
  return complex(call, (b + a * ratio) / denominator, (-a + b * ratio) / denominator);
};

defineNatives({
  [`${COMPLEX}..ctor`]: (_, receiver, [real, imaginary]) => {
    const { fields } = receiver as CsStruct;
    fields[0] = real as number;
    fields[1] = imaginary as number;
    return;
  },
  [`${COMPLEX}.get_Real`]: (_, value) => parts(value)[0],
  [`${COMPLEX}.get_Imaginary`]: (_, value) => parts(value)[1],
  [`${COMPLEX}.get_Magnitude`]: (_, value) => magnitude(...parts(value)),
  [`${COMPLEX}.get_Phase`]: (_, value) => {
    const [x, y] = parts(value);
    return Math.atan2(y, x);
  },
  [`${COMPLEX}.FromPolarCoordinates`]: (call, _, [radius, phase]) => polar(call, radius as number, phase as number),
  [`${COMPLEX}.Add`]: add,
  [`${COMPLEX}.Subtract`]: subtract,
  [`${COMPLEX}.Multiply`]: multiply,
  [`${COMPLEX}.Divide`]: divide,
  [`${COMPLEX}.op_Implicit`]: (call, _, [value]) => complex(call, value as number, 0),
  [`${COMPLEX}.op_UnaryPlus`]: (_, __, [value]) => value as Value,
  [`${COMPLEX}.op_UnaryNegation`]: (call, _, [value]) => {
    const [x, y] = parts(value);
    return complex(call, -x, -y);
  },
  [`${COMPLEX}.op_Equality`]: (_, __, [left, right]) => equal(left, right),
  [`${COMPLEX}.op_Inequality`]: (_, __, [left, right]) => !equal(left, right),
  [`${COMPLEX}.op_Addition`]: add,
  [`${COMPLEX}.op_Subtraction`]: subtract,
  [`${COMPLEX}.op_Multiply`]: multiply,
  [`${COMPLEX}.op_Division`]: divide,
  [`${COMPLEX}.Pow`]: (call, _, [value, power]) => {
    if (power === 0) return complex(call, 1, 0);
    const [x, y] = parts(value);
    if (x === 0 && y === 0) return complex(call, 0, 0);
    return polar(call, magnitude(x, y) ** (power as number), Math.atan2(y, x) * (power as number));
  },
  [`${COMPLEX}.Sqrt`]: (call, _, [value]) => {
    const [x, y] = parts(value);
    if (y === 0) return x < 0 ? complex(call, 0, Math.sqrt(-x)) : complex(call, Math.sqrt(x), 0);
    if (Math.abs(y) === Number.POSITIVE_INFINITY) return complex(call, Number.POSITIVE_INFINITY, y);
    // Scaling the components by a square of two keeps both the norm and the sum representable.
    const scale = Math.max(Math.abs(x), Math.abs(y)) >= Number.MAX_VALUE / (Math.SQRT2 + 1) ? 4 : 1;
    const t = Math.sqrt((magnitude(x / scale, y / scale) + Math.abs(x) / scale) / 2) * Math.sqrt(scale);
    return x >= 0 ? complex(call, t, y / (2 * t)) : complex(call, Math.abs(y) / (2 * t), y < 0 ? -t : t);
  },
  [`${COMPLEX}.ToString`]: (call, receiver, args) => {
    const argument = (name: string): Value =>
      args[call.method.parameters.findIndex((parameter) => parameter.name === name)] as Value;
    const format = argument('format');
    const culture = providerCulture(call.frame.runtime, argument('provider'), 'number');
    return freshString(
      formatComplex(receiver as CsStruct, format === undefined ? undefined : stringText(format as string), culture)
    );
  },
});

export function formatComplex(value: CsStruct, format: string | undefined, culture: Culture): string {
  const [x, y] = parts(value);
  return `<${formatNumber(x, 'double', format, culture)}; ${formatNumber(y, 'double', format, culture)}>`;
}

function equal(left: unknown, right: unknown): boolean {
  const [a, b] = parts(left);
  const [c, d] = parts(right);
  return a === c && b === d;
}

function parts(value: unknown): [number, number] {
  return (value as CsStruct).fields as [number, number];
}

function magnitude(x: number, y: number): number {
  const large = Math.max(Math.abs(x), Math.abs(y));
  const small = Math.min(Math.abs(x), Math.abs(y));
  const xx = large * large;
  const yy = small * small;
  const sum = xx + yy;
  if (!Number.isFinite(sum) || sum < 2 ** -1022) return Math.hypot(x, y);
  // Double.Hypot compensates the smaller square only when both exponents match.
  let tail = xx - sum + yy + fma(large, large, -xx);
  if (Math.floor(Math.log2(large)) === Math.floor(Math.log2(small))) tail += fma(small, small, -yy);
  return Math.sqrt(sum + tail);
}

function polar(call: NativeCall, radius: number, phase: number): CsStruct {
  return complex(call, radius * Math.cos(phase), radius * Math.sin(phase));
}

function complex(call: NativeCall, real: number, imaginary: number): CsStruct {
  return new CsStruct(libraryType(call, COMPLEX), [real, imaginary]);
}
